#!/usr/bin/env bash
# Builds the grader workspace: the start workspace plus a Vitest unit-test target, which the agent
# never sees. The dashboard's own Jest target hangs, so hidden specs run here instead, with the setup
# the dashboard's `refresh` branch uses on Angular 22.2: @angular/build:unit-test, runner vitest, jsdom.
# Usage: make-grader-ws.sh <base_dir> <dir>
set -euo pipefail
base=$1
dir=$2
[ -e "$dir" ] && { echo "exists: $dir" >&2; exit 1; }
export MISE_TRUSTED_CONFIG_PATHS=${MISE_TRUSTED_CONFIG_PATHS:-$(dirname "$dir")} NX_DAEMON=false NX_NO_CLOUD=true NX_TUI=false CI=true
git clone -q "$base" "$dir"
cd "$dir"
# zone.js only so Vite can resolve the import in the test bed setup; Zone stays undefined, the tests run zoneless.
pnpm add -D -w @angular/build@~22.2.0 jsdom@^27.0.0 zone.js@~0.15.1 > "$dir.install.log" 2>&1 || { tail -20 "$dir.install.log" >&2; exit 1; }
python3 - <<'EOF'
import json, pathlib
p = pathlib.Path("apps/admin-dashboard/project.json")
j = json.loads(p.read_text())
j["targets"]["test"] = {
    "executor": "@angular/build:unit-test",
    "dependsOn": j["targets"]["build"].get("dependsOn", []),  # the global styles import the design system's built CSS
    "options": {
        "tsConfig": "apps/admin-dashboard/tsconfig.spec.json",
        "buildTarget": "admin-dashboard:build:development",
        "runner": "vitest",
        "watch": False,
        "setupFiles": ["apps/admin-dashboard/src/grader-setup.ts"],
    },
}
p.write_text(json.dumps(j, indent=2) + "\n")
# jsdom has no matchMedia; the toaster in the app shell calls it. Node 26's own localStorage global is
# undefined without --localstorage-file and hides jsdom's; AuthStore reads it when its module loads.
pathlib.Path("apps/admin-dashboard/src/grader-setup.ts").write_text("""\
if (typeof globalThis.localStorage === 'undefined' || globalThis.localStorage === null) {
  const data = new Map<string, string>();
  const storage = {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (k: string) => (data.has(k) ? data.get(k)! : null),
    key: (i: number) => [...data.keys()][i] ?? null,
    removeItem: (k: string) => void data.delete(k),
    setItem: (k: string, v: string) => void data.set(k, String(v)),
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(window, 'localStorage', { configurable: true, value: storage });
}
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
});
""")
pathlib.Path("apps/admin-dashboard/tsconfig.spec.json").write_text(json.dumps({
    "extends": "./tsconfig.json",
    "compilerOptions": {"outDir": "../../dist/out-tsc", "types": ["vitest/globals"], "rootDir": "../.."},
    "include": ["src/**/*.spec.ts", "src/**/*.d.ts"],
}, indent=2) + "\n")
EOF
git add -A
git -c user.name=bench -c user.email=bench@localhost commit -q -m "grader: Vitest unit-test target"
echo "grader workspace ok: $dir"
