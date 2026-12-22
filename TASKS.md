# Atlas Eleitoral RJ 2026
Estado, pendências, decisões e histórico. Regras do projeto: `C:\mapa-eleicoes-rj-2026\AGENTS.md`.

## Onde parei
11/12/2026 · Claude Opus 5.5 — A pedido do Operador: repositório PÚBLICO, licença MIT e README limpo (`4c59a30`), site no ar pelo GitHub Pages (ramo `gh-pages`, https://luca-neves.github.io/mapa-eleicoes-rj-2026/, 200), 5 prints 4:3 tirados do site no ar e conferidos (`Desktop\linkedin\post-atlas-eleitoral\4x3`, script `capturar.py`) e rascunho do post em `texto-post.txt` (não publicado).

## Pendências
- [ ] **Votos anulados de deputados contam como válidos no site** (achado em 22/12/2026 · Claude Opus 5.6, no `C:/pergunte-ao-atlas`): `anulado` está vazio em dep_federal e dep_estadual. São 24 federais (137.043 votos) e 41 estaduais (282.368); lista em `C:/pergunte-ao-atlas/pipeline/anulados_deputados.json`. Corrigir e republicar só com o ok do Operador.
- [ ] [tarefa] Operador: abrir o site no celular dele e publicar o post quando quiser.
- [ ] "Ver estado" volta o painel para o estado mas deixa o mapa no zoom da cidade/escola (visto em 11/12/2026: legenda "Zoom 10,6×" com o painel em "Panorama Estadual"); deveria voltar ao enquadramento inicial (7,3×).
- [ ] A correlação aparece como "r = -0,00" (zero negativo) na Socioeconomia de Governador; o site também não tem favicon (404 no `favicon.ico`).
- [ ] Atualizar o site: `npm run build` em `app/` e enviar o conteúdo de `app/dist` (com `.nojekyll`) ao ramo `gh-pages` (feito à mão em 11/12 por uma pasta em `C:\temp\atlas-pages`; não há workflow, o token do `gh` não tem o escopo `workflow`).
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
- 08/12/2026 · Gemini 4 Neon (High) — Dashboard criado e enviado ao repositório privado (`3ddbf06`). Resultado de governador conferido por fora em 11/12/2026: 4.271.199 votos e 50,88% batem com a retotalização do TRE-RJ (sem os anulados, 49,27%).
- 08/12/2026 · Gemini 4 Neon (High) — Criação do projeto em `C:\mapa-eleicoes-rj-2026`, download das bases oficiais TSE 2026 e IBGE, pipeline ETL DuckDB + Pydantic (reconciliação 0 dif., 99,94% geocodificação), dashboard MapLibre, testes Playwright + prova negativa, README ilustrado com 5 prints e primeiro push privado (`3ddbf06`).
