# Atlas Eleitoral RJ 2026
Estado, pendências, decisões e histórico. Regras do projeto: `C:\mapa-eleicoes-rj-2026\AGENTS.md`.

## Onde parei
23/12/2026 · Claude Opus 5.6 — Votos anulados de 65 deputados fora das contas de válidos, vencedor, margem e concentração em cidade, bairro e escola; comparecimento da escola corrigido; empate com ordem fixa. Válidos iguais aos do TSE em 552 de 552 cidades/cargos. Publicado no `gh-pages` com ok do Operador. Próximo passo: corrigir o mais votado por bairro e os nomes fora dos 35 (primeira pendência), à espera do ok dele para publicar.

## Pendências
- [ ] [tarefa] Deputado: o "mais votado" do bairro é escolhido só entre os 35 mais votados do estado e sai errado em pelo menos 728 de 2.035 bairros (federal) e 1.130 (estadual); o voto por escola e por cidade está certo. Quem lidera fora dos 35 aparece sem nome: 32 cidades e 1.793 escolas (federal), 48 e 2.487 (estadual). Conserto: somar todos os candidatos no bairro (`processar_dados.py`, `if nr in top_numeros`) e exportar o nome de quem aparece.
- [ ] [tarefa] Operador: abrir o site no celular dele e publicar o post quando quiser.
- [ ] [tarefa] "Ver estado" volta o painel para o estado mas deixa o mapa no zoom da cidade/escola (visto em 11/12/2026: legenda "Zoom 10,6×" com o painel em "Panorama Estadual"); deveria voltar ao enquadramento inicial (7,3×).
- [ ] [tarefa] A correlação aparece como "r = -0,00" (zero negativo) na Socioeconomia de Governador; o site também não tem favicon (404 no `favicon.ico`).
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
- 11/12/2026 · Claude Opus 5.5 — A pedido do Operador: repositório PÚBLICO, licença MIT e README limpo (`4c59a30`), site no ar pelo GitHub Pages (ramo `gh-pages`, https://luca-neves.github.io/mapa-eleicoes-rj-2026/, 200), 5 prints 4:3 tirados do site no ar e conferidos (`Desktop\linkedin\post-atlas-eleitoral\4x3`, script `capturar.py`) e rascunho do post em `texto-post.txt` (não publicado).
- 08/12/2026 · Gemini 4 Neon (High) — Dashboard criado e enviado ao repositório privado (`3ddbf06`). Resultado de governador conferido por fora em 11/12/2026: 4.271.199 votos e 50,88% batem com a retotalização do TRE-RJ (sem os anulados, 49,27%).
- 08/12/2026 · Gemini 4 Neon (High) — Criação do projeto em `C:\mapa-eleicoes-rj-2026`, download das bases oficiais TSE 2026 e IBGE, pipeline ETL DuckDB + Pydantic (reconciliação 0 dif., 99,94% geocodificação), dashboard MapLibre, testes Playwright + prova negativa, README ilustrado com 5 prints e primeiro push privado (`3ddbf06`).
