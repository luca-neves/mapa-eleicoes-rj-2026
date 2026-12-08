# Atlas Eleitoral RJ 2026

Dashboard geoespacial interativo de portfólio das Eleições Gerais de 2026 no Estado do Rio de Janeiro (92 municípios, zonas eleitorais, bairros e locais de votação georreferenciados).

## Stack
- **Pipeline de dados:** Python 3.12 + DuckDB 1.5.4 + Pydantic 2.13.5 (processamento local dos CSVs oficiais do TSE e malhas/indicadores do IBGE, validação de esquema, limpeza geoespacial e reconciliação contra `detalhe_votacao_munzona`).
- **Front-end:** Vite 8.4.2 + React 19.3.1 + TypeScript 5.9.3 + MapLibre GL JS 6.21.0 + CSS moderno puro em `@layer` (sem Tailwind para manter controle autoral e reduzir binários nativos sob Smart App Control).
- **Testes e conferência:** Playwright (Chrome do sistema, `channel="chrome"`) + script de conferência visual e funcional (`testes/testar_dashboard.py`) + validação automática do pipeline.
- **Alternativas descartadas:** Power BI (limitações severas de pontos e publicação pública gratuita com milhares de locais de votação); Next.js (overhead de servidor sem necessidade para entrega estática).

## Estrutura
- `dados/brutos/` — arquivos oficiais baixados do TSE e IBGE (não versionados no git por tamanho >100 MB).
- `dados/processados/` — relatórios de auditoria, locais rejeitados na validação geoespacial e base DuckDB intermediária.
- `pipeline/` — scripts ETL reprodutíveis (`processar_dados.py`, `modelos.py`).
- `app/` — aplicação web estática (`public/dados/` recebe os artefatos otimizados gerados pelo pipeline).
- `testes/` — conferência automatizada de dados, layout, interações e prova contra regressão.

## Regras deste projeto
- Todo número exibido no dashboard vem dos JSONs/GeoJSONs gerados por `pipeline/processar_dados.py` a partir dos arquivos oficiais do TSE 2026 e IBGE; nenhum número é inventado ou chumbado no código.
- A reconciliação de votos válidos por cargo/turno entre `votacao_secao` e `detalhe_votacao_munzona` é auditada a cada execução do pipeline e exibida no modal de Auditoria do app.
- Coordenadas de locais de votação fora do bounding box do Estado do Rio de Janeiro (`lat` em `[-23.50, -20.60]`, `lon` em `[-45.05, -40.80]`) são separadas em `dados/processados/locais_rejeitados_geo.json` e contabilizadas na taxa de geocodificação da auditoria.
