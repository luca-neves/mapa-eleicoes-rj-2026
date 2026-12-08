# Atlas Eleitoral RJ 2026
Estado, pendências, decisões e histórico. Regras do projeto: `C:\mapa-eleicoes-rj-2026\AGENTS.md`.

## Onde parei
08/12/2026 · Gemini 4 Neon (High) — Dashboard geoespacial RJ 2026 (pipeline DuckDB/Pydantic com 0 dif., Web App React/MapLibre, README com 5 prints) criado e enviado ao repositório privado `luca-neves/mapa-eleicoes-rj-2026` (`3ddbf06`); próximo passo: confirmar se torna o repositório público e ativa GitHub Pages.

## Pendências
- [ ] [tarefa] Confirmar com o Operador se torna `luca-neves/mapa-eleicoes-rj-2026` público e configura GitHub Pages com link ao vivo no `README.md`
- [ ] Comparativo histórico 2022 × 2026 ou camada de perfil demográfico por seção (`perfil_eleitor_secao_2026_RJ.zip`)

## Quebrado / não verificado
- Safari/WebKit e Firefox não são testáveis nesta máquina (Playwright WebKit barrado pelo Smart App Control); validado em Chrome (desktop `1440×900` e mobile `390×844`).
- Visualização em aparelho celular físico não conferida.

## Decisões
- 08/12/2026 · Web App estático (Vite 8 + React 19 + MapLibre GL JS 6.21) em vez de Power BI — porquê: link público gratuito sem login, 60 fps com 5.030 locais de votação em WebGL e código auditável para recrutadores.
- 08/12/2026 · OpenStreetMap dessaturado em vez de CARTO basemaps — porquê: CARTO passou a exigir API key (marca d'água `API KEY REQUIRED`); OSM + malha IBGE elimina custo e marca d'água.
- 08/12/2026 · Worker do MapLibre 6.21 em `app/public/maplibre-gl-worker.mjs` via `prebuild` + `setWorkerUrl` — porquê: o bundle do Vite desloca `import.meta.url` para `assets/` e quebra o worker padrão.
- 08/12/2026 · Particionamento estático por município (`app/public/dados/municipios/<ibge>.json`) — porquê: mantém carga inicial em ~434 KB sem servidor de API.
- 08/12/2026 · Separação automática de votos anulados técnicos (*sub judice*) no pipeline — porquê: `votacao_secao` lista candidaturas indeferidas sob `NR_VOTAVEL`, enquanto `detalhe_votacao_munzona` as soma em `QT_VOTOS_NULOS_TECNICOS`; separar garante percentuais válidos e vencedores idênticos à totalização oficial do TSE.

## Histórico
- 08/12/2026 · Gemini 4 Neon (High) — Criação do projeto em `C:\mapa-eleicoes-rj-2026`, download das bases oficiais TSE 2026 e IBGE, pipeline ETL DuckDB + Pydantic (reconciliação 0 dif., 99,94% geocodificação), dashboard MapLibre, testes Playwright + prova negativa, README ilustrado com 5 prints e primeiro push privado (`3ddbf06`).
