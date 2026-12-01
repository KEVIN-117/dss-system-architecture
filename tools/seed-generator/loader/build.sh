#!/usr/bin/env bash
# Construye la imagen seed-loader a partir de un dataset validado en out/dataset/<id>/.
# Uso: loader/build.sh [<dataset_dir>|<dataset_id>]   (por defecto el único dataset en out/dataset/)
# NO hace push: kevin117rodriguez/dss-oltp-seed-loader:<dataset_id> y :latest quedan solo locales.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
REPO="${LOADER_IMAGE_REPO:-kevin117rodriguez/dss-oltp-seed-loader}"
PY="$(command -v python3 || command -v python)"

arg="${1:-}"
if [ -z "$arg" ]; then
  mapfile -t found < <(find "$ROOT/out/dataset" -mindepth 1 -maxdepth 1 -type d 2>/dev/null)
  [ "${#found[@]}" -eq 1 ] || { echo "Indique el dataset (hay ${#found[@]} en out/dataset)." >&2; exit 1; }
  arg="${found[0]}"
fi
[ -d "$arg" ] || arg="$ROOT/out/dataset/$arg"
DS="$(cd "$arg" && pwd)"
[ -f "$DS/manifest.json" ] || { echo "No existe $DS/manifest.json" >&2; exit 1; }

STAGE="$HERE/.build"
rm -rf "$STAGE"; mkdir -p "$STAGE/payload/oltp"

# Valida contra el manifest, comprime los CSV y arma tables.tsv en el orden de load-order.txt.
"$PY" - "$DS" "$STAGE" "$HERE/load-order.txt" <<'PYEOF'
import gzip, hashlib, json, shutil, sys
from pathlib import Path
ds, stage, order_file = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
m = json.loads((ds / 'manifest.json').read_text(encoding='utf-8'))
order = [l.strip() for l in order_file.read_text(encoding='utf-8').splitlines() if l.strip() and not l.startswith('#')]
tables = {f['table']: f for f in m['files'] if f.get('role') == 'table'}
if set(tables) != set(order):
    sys.exit(f"Las tablas del manifest no coinciden con loader/load-order.txt: sobran {sorted(set(tables)-set(order))}, faltan {sorted(set(order)-set(tables))}")
def q(c): return '"' + c.replace('"', '""') + '"'
lines = []
for t in order:
    f = tables[t]
    src = ds / f['path']
    h = hashlib.sha256()
    out = stage / 'payload' / 'oltp' / (src.name + '.gz')
    with open(src, 'rb') as r, open(out, 'wb') as raw:
        # mtime=0 y sin nombre: gzip determinista
        with gzip.GzipFile(filename='', mode='wb', fileobj=raw, compresslevel=6, mtime=0) as gz:
            while chunk := r.read(1 << 20):
                h.update(chunk); gz.write(chunk)
    if h.hexdigest() != f['sha256']:
        sys.exit(f"sha256 distinto para {f['path']}: {h.hexdigest()} != {f['sha256']}")
    lines.append('\t'.join([t, str(f['rows']), f['sha256'], out.name, ','.join(q(c) for c in f['columns'])]))
    print(f"  ok {t}: {f['rows']} filas", file=sys.stderr)
(stage / 'payload' / 'tables.tsv').write_text('\n'.join(lines) + '\n', encoding='utf-8', newline='\n')
shutil.copy(ds / 'manifest.json', stage / 'payload' / 'manifest.json')
msha = hashlib.sha256((ds / 'manifest.json').read_bytes()).hexdigest()
(stage / 'payload' / 'dataset.env').write_text(f"DATASET_ID={m['dataset_id']}\nMANIFEST_SHA256={msha}\n", encoding='utf-8', newline='\n')
print(m['dataset_id'])
PYEOF

DATASET_ID="$(sed -n 's/^DATASET_ID=//p' "$STAGE/payload/dataset.env")"
MANIFEST_SHA256="$(sed -n 's/^MANIFEST_SHA256=//p' "$STAGE/payload/dataset.env")"
# El tag incluye el sha del manifest: el mismo dataset_id regenerado produce otro tag,
# así nunca se pisa un tag ya publicado ni la VPS usa una imagen vieja en caché.
TAG="$DATASET_ID-${MANIFEST_SHA256:0:8}"
cp "$HERE/load.sh" "$STAGE/load.sh"
cp "$HERE/Dockerfile" "$STAGE/Dockerfile"

echo "Construyendo $REPO:$TAG ..."
docker build --build-arg "DATASET_ID=$DATASET_ID" -t "$REPO:$TAG" -t "$REPO:latest" "$STAGE"
rm -rf "$STAGE"

size="$(docker image inspect --format '{{.Size}}' "$REPO:$TAG")"
echo "Imagen: $REPO:$TAG (y :latest local) - $((size / 1024 / 1024)) MB. NO se hizo push."
echo "Publicar (decisión del usuario): docker push $REPO:$TAG"
echo "En compose.dokploy.yml use image: $REPO:$TAG"
