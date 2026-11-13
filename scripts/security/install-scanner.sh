#!/usr/bin/env bash
# Pinned CLI releases, verified before execution. No organization-license action or secrets needed.
set -euo pipefail
scanner="${1:?Expected gitleaks or trivy}"
destination="${2:?Expected a dedicated tools directory}"
platform="$(uname -s)/$(uname -m)"
case "$scanner/$platform" in
  gitleaks/Linux/x86_64)
    version=8.30.1; asset="gitleaks_${version}_linux_x64.tar.gz"
    checksum=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb ;;
  gitleaks/Darwin/arm64)
    version=8.30.1; asset="gitleaks_${version}_darwin_arm64.tar.gz"
    checksum=b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5 ;;
  trivy/Linux/x86_64)
    version=0.76.2; asset="trivy_${version}_Linux-64bit.tar.gz"
    checksum=bc0fc726e017b8927a62b2d3531d7a84ee01769daf5c99ed866dced54089fdbf ;;
  trivy/Darwin/arm64)
    version=0.76.2; asset="trivy_${version}_macOS-ARM64.tar.gz"
    checksum=ae7ea358326960406b703c77b2ac490190797d80b306b5b50c2a27221da0a5b8 ;;
  *) echo 'Unsupported scanner/platform. Review and pin a release checksum first.' >&2; exit 2 ;;
esac
case "$scanner" in
  gitleaks) repository=gitleaks/gitleaks ;;
  trivy) repository=aquasecurity/trivy ;;
esac
mkdir -p "$destination"
download_dir="$(mktemp -d "$destination/download.XXXXXX")"
trap 'rm -rf "$download_dir"' EXIT
curl --fail --silent --show-error --location --proto '=https' --tlsv1.2 --max-time 180 \
  "https://github.com/$repository/releases/download/v$version/$asset" -o "$download_dir/archive.tar.gz"
python3 - "$download_dir/archive.tar.gz" "$checksum" <<'PY'
import hashlib, pathlib, sys
if hashlib.sha256(pathlib.Path(sys.argv[1]).read_bytes()).hexdigest() != sys.argv[2]:
    raise SystemExit('Scanner checksum verification failed.')
PY
tar -xzf "$download_dir/archive.tar.gz" -C "$download_dir" "$scanner"
install -m 755 "$download_dir/$scanner" "$destination/$scanner"
echo "Verified $scanner $version installed."
