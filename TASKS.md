# TASKS — Atlas Eleitoral RJ 2026

**Onde parei:** 08/12/2026 · Gemini 4 Neon (High) — Dashboard geoespacial das Eleições 2026 RJ (pipeline Python/DuckDB/Pydantic + Web App React/TypeScript/MapLibre GL JS + testes Playwright) construído e validado localmente.

## Pendências
- (Opcional) Publicar repositório privado/público no GitHub (`gh repo create`) e ativar GitHub Pages / Vercel para link ao vivo no portfólio.
- (Opcional) Adicionar comparativo histórico 2022 × 2026 ou camada de perfil demográfico do eleitorado por seção (`perfil_eleitor_secao_2026_RJ.zip`).

## Quebrado / não verificado
- Safari/WebKit e Firefox não são testáveis localmente (Playwright WebKit barrado pelo Smart App Control); validado em Chrome (desktop 1440×900 e mobile 390×844).

## Decisões
- **Web App estático (Vite 8 + React 19 + MapLibre GL JS 6.21) em vez de Power BI:** permite link público gratuito sem login, 60 fps com 5.030 locais de votação em WebGL e código auditável no GitHub.
- **Basemap OpenStreetMap dessaturado em vez de CARTO:** CARTO passou a exigir API key (marca d'água `API KEY REQUIRED`); OSM + malha oficial do IBGE elimina custo e marca d'água.
- **Worker do MapLibre 6.21 em `public/maplibre-gl-worker.mjs`:** o bundle do Vite desloca `import.meta.url` para `assets/`; copiar o worker via `prebuild` + `setWorkerUrl` garante funcionamento em dev, preview e hospedagem estática.
- **Particionamento estático por município (`dados/municipios/<ibge>.json`):** mantém a carga inicial em ~434 KB enquanto preserva detalhamento completo de bairros e escolas nos 5 cargos.

## Histórico
- 08/12/2026: Criação do projeto em `C:\mapa-eleicoes-rj-2026`, download das bases oficiais TSE 2026 e IBGE (92 municípios), pipeline ETL DuckDB + Pydantic (0 diferença na reconciliação dos 5 cargos/turnos), dashboard WebGL e suíte Playwright.
