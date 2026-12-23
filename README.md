# Atlas Eleitoral RJ 2026

**[Abrir o mapa ao vivo](https://luca-neves.github.io/mapa-eleicoes-rj-2026/)**

Mapa interativo das Eleições Gerais de 2026 no Estado do Rio de Janeiro, feito sobre os dados abertos do TSE e do IBGE (malha municipal, Censo 2022 e PIB 2023). Vai dos 92 municípios até cada um dos 5.030 locais de votação.

Um pipeline local em Python, DuckDB e Pydantic prepara os dados e confere os votos por seção contra a totalização oficial do TSE. O resultado é publicado como site estático em React, TypeScript e MapLibre GL JS, sem servidor.

![Panorama Estadual: Governador RJ 2026](docs/prints/01-panorama-governador-rj.png)

## Números do projeto

| Dimensão | Valor verificado |
|---|---|
| Cobertura territorial | 92 / 92 municípios do RJ (100% de casamento TSE × IBGE) |
| Granularidade espacial | Estado → Mesorregiões → Municípios → 2.039 bairros → 5.030 locais de votação |
| Cargos incluídos | Presidente (1º e 2º turnos), Governador, Senador (2 vagas), Dep. Federal e Dep. Estadual |
| Taxa de geocodificação | 99,94% (`5.058` válidos de `5.061` no cadastro TSE; 3 rejeitados auditados) |
| Reconciliação oficial | 0 votos de diferença entre boletins por seção e `detalhe_votacao_munzona` nos 5 cargos/turnos |
| Carga inicial do front-end | ~434 KB (malha + resumo + auditoria), sem servidor de banco de dados em produção |

---

## Visões e análises implementadas

### 1. Zoom contínuo até o nível de escola (5.030 locais em WebGL)

Ao clicar em um município ou dar zoom acima de `10×`, o mapa transita automaticamente para os pontos georreferenciados dos locais de votação (`NR_LATITUDE` e `NR_LONGITUDE` do TSE), com raio proporcional ao eleitorado apto. No exemplo abaixo, a divisão territorial dentro da cidade do Rio de Janeiro (Zona Oeste × Zona Norte/Centro/Barra) e o detalhamento de um local individual em Bonsucesso (`13.078` aptos, `30` seções):

![Drill-down até local de votação na cidade do Rio de Janeiro](docs/prints/02-drilldown-escolas-rio.png)

### 2. Migração 1º → 2º turno (Presidente) e redutos eleitorais

Para a disputa presidencial, a camada de Migração 1º → 2º turno usa escala divergente para evidenciar o ganho ou perda em pontos percentuais de cada candidato por município e por escola, destacando as 9 cidades que viraram de vencedor entre os turnos. Em todos os 5 cargos (inclusive proporcionais), clicar em qualquer candidato no ranking ativa o modo Reduto, exibindo a concentração territorial daquela candidatura no estado.

![Migração de votos entre 1º e 2º turnos para Presidente no RJ](docs/prints/03-migracao-presidente-turnos.png)

### 3. Cruzamento socioeconômico IBGE (PIB per capita e População)

A aba Socioeconomia IBGE cruza os resultados eleitorais dos 92 municípios com o PIB per capita (IBGE 2023) e a População Residente (Censo 2022) em escala logarítmica, calculando o coeficiente de correlação de Pearson (`r`) em tempo real. Passar o mouse sobre qualquer ponto do gráfico destaca o município correspondente no mapa, acompanhado pelo consolidado das 6 mesorregiões fluminenses.

![Dispersão socioeconômica IBGE e resumo por mesorregião](docs/prints/04-socioeconomia-ibge.png)

### 4. Auditoria de integridade embarcada

O botão Auditoria TSE no topo abre o relatório gerado pelo próprio pipeline ETL, provando a reconciliação independente entre os arquivos por seção (`votacao_secao_2026_RJ` / `BR`) e a totalização oficial por município e zona (`detalhe_votacao_munzona_2026`), incluindo o tratamento de votos anulados técnicos (*sub judice*).

![Modal de auditoria de integridade e reconciliação oficial TSE](docs/prints/05-auditoria-tse.png)

---

## Arquitetura e decisões de engenharia

```mermaid
flowchart LR
    A["TSE Dados Abertos<br/>(CSV Latin-1 ~700 MB)"] --> C["pipeline/processar_dados.py<br/>Python 3.12 · DuckDB 1.5 · Pydantic 2"]
    B["IBGE API v3<br/>(Malha UF 33 · Censo 2022 · PIB 2023)"] --> C
    C --> D["Validação e Auditoria<br/>Bounding box RJ · Reconciliação 0 dif."]
    C --> E["Artefatos estáticos otimizados<br/>malha_rj.geojson · resumo_cargos.json"]
    C --> F["Particionamento sob demanda<br/>locais_rj.geojson · 92 municipios/*.json"]
    E --> G["Web App Estático<br/>React 19 · TypeScript · MapLibre GL JS 6"]
    F --> G
```

### Decisões técnicas relevantes

1. Votos anulados: no CSV por seção do TSE, candidaturas indeferidas ou anuladas mantêm os votos sob o número do candidato (caso dos `274.411` votos de Garotinho para Governador), enquanto `detalhe_votacao_munzona` os soma aos nulos. Em presidente, governador e senador, o pipeline acha o candidato pelo cadastro e pelo total anulado. Em deputado, o TSE publica só o total por zona, então `pipeline/achar_anulados.py` resolve quem são por programação inteira: 24 candidatos a federal (137.043 votos) e 41 a estadual (282.368), com a soma exata nas 183 zonas e solução única. O pipeline para se os votos válidos de algum município não baterem com o TSE.
2. Validação geoespacial explícita: coordenadas do TSE chegam com vírgula decimal em `Latin-1` e ocasionalmente apresentam outliers. O contrato Pydantic (`pipeline/modelos.py`) valida cada ponto contra o bounding box do Estado do Rio de Janeiro (`lat ∈ [-23.50, -20.60]`, `lon ∈ [-45.05, -40.80]`) e registra os `3` locais rejeitados em `dados/processados/locais_rejeitados_geo.json`.
3. Particionamento estático sem backend: em vez de carregar um monolito de dezenas de megabytes ou manter um servidor de API pago, o pipeline exporta uma carga inicial de ~434 KB (`malha_rj.geojson` + `resumo_cargos.json` + `auditoria.json`), carrega `locais_rj.geojson` em paralelo para renderização GPU no MapLibre e busca `municipios/<cod_ibge>.json` sob demanda apenas quando o usuário abre um município.
4. Verificação automatizada contra regressão: a suíte em `testes/testar_dashboard.py` (Playwright + Chrome) valida os contratos em disco, testa as interações de cargo/turno/drill-down/modal, confere ausência de overflow horizontal em desktop e mobile e possui prova negativa (`testes/provar_sabotagem.py`) confirmando que a validação falha caso qualquer total oficial seja alterado.

### Reconciliação oficial verificada (TSE 2026: RJ)

| Cargo | Turno | Comparecimento oficial | Soma boletins (seções) | Votos anulados | Diferença | Status |
|---|---:|---:|---:|---:|---:|---|
| Presidente | 1º | 9.859.802 | 9.859.802 | 387 | 0 | `OK` |
| Presidente | 2º | 10.077.449 | 10.077.449 | 0 | 0 | `OK` |
| Governador | 1º | 9.845.867 | 9.845.867 | 274.411 | 0 | `OK` |
| Senador (2 vagas) | 1º | 9.845.867 | 19.691.734 | 5.825 | 0 | `OK` |
| Deputado Federal | 1º | 9.845.867 | 9.845.867 | 137.043 | 0 | `OK` |
| Deputado Estadual | 1º | 9.845.867 | 9.845.867 | 282.368 | 0 | `OK` |

---

## Stack

- Pipeline ETL: Python 3.12 · DuckDB 1.5.4 · Pydantic 2.13.5
- Front-end: Vite 8.4.2 · React 19.3.1 · TypeScript 5.9.3 · MapLibre GL JS 6.21.0 · Lucide React 1.89.0 · CSS moderno em `@layer`
- Testes: Playwright (Python) + prova negativa de integridade

## Estrutura do repositório

```text
mapa-eleicoes-rj-2026/
├── pipeline/
│   ├── modelos.py                 # Contratos Pydantic v2 e validação de bounding box RJ
│   └── processar_dados.py         # ETL DuckDB (TSE + IBGE -> artefatos estáticos + auditoria)
├── app/
│   ├── public/dados/              # Dados processados prontos para servir (434 KB base + 92 municípios)
│   └── src/
│       ├── components/
│       │   ├── BarraTopo.tsx      # Seletores de cargo, turno, camada e botão de auditoria
│       │   ├── MapaRJ.tsx         # Mapa WebGL MapLibre (92 municípios + 5.030 escolas)
│       │   ├── PainelAnalitico.tsx# KPIs, ranking clicável, tabelas e abas contextuais
│       │   ├── GraficoDispersao.tsx# Dispersão SVG responsiva (PIB/Pop × voto + Pearson r)
│       │   └── ModalAuditoria.tsx # Dialog acessível de metodologia e reconciliação TSE
│       ├── styles/                # Tokens CSS e layout de bancada responsivo
│       └── utils/formatacao.ts    # Formatadores pt-BR, escalas de cor e correlação de Pearson
├── dados/processados/             # auditoria.json e locais_rejeitados_geo.json
├── testes/
│   ├── testar_dashboard.py        # Testes E2E Playwright (desktop 1440×900 + mobile 390×844)
│   └── provar_sabotagem.py        # Prova negativa de detecção de divergência nos dados
└── docs/prints/                   # Capturas de tela do dashboard
```

---

## Como executar localmente

Os dados processados e auditados já estão incluídos em `app/public/dados/`, então basta subir o front-end:

```powershell
cd app
npm install
npm run dev
```

Build de produção:

```powershell
cd app
npm run build
npm run preview
```

Executar a suíte automatizada de testes (após `npm run build`):

```powershell
python testes/testar_dashboard.py
python testes/provar_sabotagem.py
```

Para reprocessar os dados do zero a partir dos arquivos brutos do TSE (`dados/brutos/extraidos/`):

```powershell
python pipeline/processar_dados.py
```

## Fontes oficiais

- TSE: Portal de Dados Abertos (2026): `votacao_secao_2026_RJ.zip`, `votacao_secao_2026_BR.zip`, `detalhe_votacao_munzona_2026.zip`, `eleitorado_local_votacao_2026.zip`, `consulta_cand_2026.zip` ([dadosabertos.tse.jus.br](https://dadosabertos.tse.jus.br/)).
- IBGE: Serviço de Dados (API v3): Malha Municipal UF 33, População Residente (Censo 2022, agregado `4714`) e PIB Municipal (2023, agregado `5938`) ([servicodados.ibge.gov.br](https://servicodados.ibge.gov.br/)).
- Mapa base: OpenStreetMap ([openstreetmap.org](https://www.openstreetmap.org/)).

## Licença

Código sob a licença MIT (`LICENSE`). Os dados são públicos, do TSE (Portal de Dados Abertos) e do IBGE.
