#!/bin/bash
# Installs the Python libraries that run_code offers, into the agent's data folder.
set -euo pipefail
target="${1:-${MY_AGENT_DATA_DIR:?}}/python"
if [ -d "$target/pandas" ]; then echo "已经装好：$target"; exit; fi
python3 -m pip install --cert /etc/ssl/cert.pem --no-cache-dir --no-compile --disable-pip-version-check --only-binary :all: \
  --target "$target" numpy pandas matplotlib pillow openpyxl
# exFAT drives keep extended attributes in extra files, which these packages mistake for their own.
find "$target" -name "._*" -delete
find "$target" -type d -name tests -prune -exec rm -rf {} +
# Finding fonts takes half a minute, so it is done once here.
PYTHONDONTWRITEBYTECODE=1 PYTHONPATH="$target" MPLCONFIGDIR="$target/.matplotlib" python3 -c "import matplotlib.font_manager"
