# Atlas Eleitoral RJ 2026

Dashboard geoespacial interativo de portfólio das Eleições Gerais de 2026 no Estado do Rio de Janeiro (92 municípios, 2.039 bairros e 5.030 locais de votação com voto apurado).

## Stack
- **Pipeline de dados:** Python 3.12 + DuckDB 1.5.4 + Pydantic 2.13.5 (CSVs oficiais do TSE 2026 e APIs v3 do IBGE).
- **Front-end:** Vite 8.4.2 + React 19.3.1 + TypeScript 5.9.3 + MapLibre GL JS 6.21.0 + Lucide React 1.89.0 + CSS moderno em `@layer` (sem Tailwind para controle autoral e menor superfície nativa sob Smart App Control).
- **Testes:** Playwright Python (`channel="chrome"`, servindo `app/dist` via `page.route`) em `testes/testar_dashboard.py` e prova negativa em `testes/provar_sabotagem.py`.
- **Alternativas descartadas:** Power BI (limite de pontos e restrições de Publish to Web com milhares de locais) e CARTO basemaps (marca d'água `API KEY REQUIRED`).

## Estrutura
- `dados/brutos/` — arquivos oficiais do TSE e IBGE (fora do git via `.gitignore`).
- `dados/processados/` — `auditoria.json`, `locais_rejeitados_geo.json` e banco intermediário DuckDB (`.duckdb` ignorado no git).
- `pipeline/` — `processar_dados.py` e `modelos.py` (caminhos relativos a `Path(__file__).resolve().parent.parent`).
- `app/` — aplicação estática (`public/dados/` recebe os JSONs/GeoJSONs otimizados).
- `docs/prints/` — capturas verificadas usadas no `README.md`.
- `testes/` — suíte E2E Playwright e prova negativa de integridade.

## Regras e armadilhas deste projeto
- **MapLibre GL JS 6.21 + Vite 8:** `maplibre-gl` busca `maplibre-gl-worker.mjs` relativo a `import.meta.url`, que aponta para `dist/assets/` após o build e falha com `Worker failed to load`. Manter o script `prebuild` no `package.json` copiando `maplibre-gl-worker.mjs` para `app/public/` e `maplibregl.setWorkerUrl(...)` em `MapaRJ.tsx`; na rota de teste do Playwright, servir `.mjs` como `application/javascript`.
- **TSE 2026 — votos anulados técnicos (*sub judice*):** `votacao_secao_2026_*.csv` mantém votos de candidaturas indeferidas (ex.: 274.411 votos de Garotinho em Governador) sob `NR_VOTAVEL`, enquanto `detalhe_votacao_munzona_2026_*.csv` os soma em `QT_VOTOS_NULOS_TECNICOS`. A coluna oficial de legenda é `QT_VOTOS_LEG_VALIDOS`. Nunca calcular vencedor ou percentual válido sem descontar anulados técnicos.
- **TSE 2026 — coordenadas e locais:** `eleitorado_local_votacao_2026.zip` separa CSVs por UF (`eleitorado_local_votacao_2026_RJ.csv`), com decimais em vírgula (`Latin-1`). Validar sempre contra o bounding box do RJ (`lat ∈ [-23.50, -20.60]`, `lon ∈ [-45.05, -40.80]`) e separar rejeitados em `dados/processados/locais_rejeitados_geo.json`.
- **Basemap sem API key:** usar OpenStreetMap (`tile.openstreetmap.org`) dessaturado; CARTO agora exige chave e pinta `API KEY REQUIRED`.
- **Repositório:** `luca-neves/mapa-eleicoes-rj-2026` (no `gh auth status` aparece o login antigo `luca-agi`, mas `gh api user` resolve para `luca-neves`).
