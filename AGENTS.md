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
- **TSE 2026 — votos anulados:** `votacao_secao_2026_*.csv` mantém os votos de candidaturas anuladas (ex.: 274.411 de Garotinho em Governador) sob `NR_VOTAVEL`, enquanto `detalhe_votacao_munzona_2026_*.csv` os soma em `QT_VOTOS_NULOS_TECNICOS`, `QT_TOTAL_VOTOS_ANULADOS` e `QT_TOTAL_VOTOS_ANUL_SUBJUD`. O cadastro não marca os deputados: quem são sai de `pipeline/achar_anulados.py` (24 federais, 41 estaduais) e fica em `pipeline/anulados_deputados.json`; rode de novo se o TSE republicar. `conferir_validos` para o pipeline se algum município não bater. Legenda oficial: `QT_VOTOS_LEG_VALIDOS`.
- **TSE 2026 — coordenadas e locais:** `eleitorado_local_votacao_2026.zip` separa CSVs por UF (`eleitorado_local_votacao_2026_RJ.csv`), com decimais em vírgula (`Latin-1`). Validar sempre contra o bounding box do RJ (`lat ∈ [-23.50, -20.60]`, `lon ∈ [-45.05, -40.80]`) e separar rejeitados em `dados/processados/locais_rejeitados_geo.json`.
- **Comparecimento por escola** é o campo `c` (todo voto da urna, com anulados e legenda); somar válidos, brancos e nulos dá menos. As escolas somam o oficial em 90 cidades: faltam 3 escolas sem coordenada em Arraial do Cabo e um local de Nova Iguaçu fora do cadastro (3.861 votos no 1º turno).
- **Corte `top_n` (35 em deputado)** serve só para a lista exibida. Vencedor, margem e soma de bairro saem de todos os candidatos, senão o líder local que não está entre os 35 do estado some do resultado.
- **Basemap sem API key:** usar OpenStreetMap (`tile.openstreetmap.org`) dessaturado; CARTO agora exige chave e pinta `API KEY REQUIRED`.
- **Repositório:** `luca-neves/mapa-eleicoes-rj-2026` (no `gh auth status` aparece o login antigo `luca-agi`, mas `gh api user` resolve para `luca-neves`).
