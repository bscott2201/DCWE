# DCWE: Dungeon Crawler Carl RPG for Foundry VTT v14 (homebrew)

| Folder | Package | Foundry type |
|---|---|---|
| `dcc-carl/` | Game system: data models, sheets, checks, Evade Checks, Health Bar damage | system |
| `dcc-carl-content/` | Compendium content built from the private Obsidian vault, plus first-load importer | module |
| `dcc-carl-world/` | Ready-to-launch world that enables the content module | world |
| `tools/` | `convert.mjs` (vault to pack JSON) and `build.mjs` (compile LevelDB packs) | build |

**Private content.** `dcc-carl-content` is generated from personally owned sourcebooks. Keep this repository private and don't publish the module.

## Build

```bash
cd tools && npm install
node build.mjs /path/to/DCC-RPG-vault   # regenerates dcc-carl-content/packs-src and compiles dcc-carl-content/packs
npm run package                          # writes dist/*.zip and dist/*.json for a release
```

## Install on hosted Foundry

Attach the files in `dist/` to a GitHub release (`system.json`, `module.json`, `world.json` and the three zips). The manifests point to `releases/latest/download/...`. A private repo's release assets need authentication, so a hosted server can't fetch them by manifest URL. On a hosted service, upload the zips directly instead (for example via the host's file manager into `Data/systems`, `Data/modules` and `Data/worlds`).

## How play works

See the "Start Here" journal in the DCC Rules Reference compendium (`tools/start-here.html`).
