"""Pipeline ETL reprodutível (DuckDB + Pydantic) — Eleições 2026 RJ (TSE + IBGE).

Lê os arquivos oficiais baixados do Portal de Dados Abertos do TSE e API do IBGE,
reconcilia os totais de seção contra `detalhe_votacao_munzona`, valida coordenadas
dos locais de votação dentro do polígono do RJ e exporta artefatos estáticos
otimizados para o dashboard web em `app/public/dados/`.
"""

from __future__ import annotations

import json
import sys
import time
import unicodedata
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any

import duckdb
from modelos import (
    LAT_MAX_RJ,
    LAT_MIN_RJ,
    LON_MAX_RJ,
    LON_MIN_RJ,
    AuditoriaPipeline,
    CandidatoMeta,
    LocalVotacao,
    MunicipioMeta,
    ReconciliacaoCargo,
)

sys.stdout.reconfigure(encoding="utf-8")

RAIZ = Path(__file__).resolve().parent.parent
BRUTOS = RAIZ / "dados" / "brutos"
EXT = BRUTOS / "extraidos"
PROC = RAIZ / "dados" / "processados"
OUT = RAIZ / "app" / "public" / "dados"
OUT_MUN = OUT / "municipios"

PROC.mkdir(parents=True, exist_ok=True)
OUT.mkdir(parents=True, exist_ok=True)
OUT_MUN.mkdir(parents=True, exist_ok=True)


# Paleta editorial distinta por partido (contraste verificado sobre papel claro #F5F6F4)
COR_PARTIDO: dict[str, str] = {
    "PL": "#1B4F9C",
    "PT": "#C62828",
    "PSD": "#D97706",
    "REPUBLICANOS": "#0D7C72",
    "PSOL": "#7C3AED",
    "NOVO": "#EA580C",
    "MISSÃO": "#3730A3",
    "UNIÃO": "#0284C7",
    "PP": "#2563EB",
    "MDB": "#15803D",
    "PDT": "#B45309",
    "PSB": "#BE185D",
    "PODE": "#0369A1",
    "PSDB": "#1D4ED8",
    "AVANTE": "#C2410C",
    "SOLIDARIEDADE": "#D946EF",
    "PRD": "#4D7C0F",
    "PC do B": "#991B1B",
    "PV": "#16A34A",
    "REDE": "#059669",
    "UP": "#9F1239",
    "PSTU": "#7F1D1D",
    "PCO": "#881337",
    "PCB": "#A21CAF",
    "DC": "#0F766E",
    "PRTB": "#65A30D",
    "MOBILIZA": "#6D28D9",
    "AGIR": "#0891B2",
    "DEMOCRATA": "#475569",
}

PALETA_RESERVA = [
    "#1B4F9C",
    "#C62828",
    "#D97706",
    "#0D7C72",
    "#7C3AED",
    "#EA580C",
    "#0284C7",
    "#15803D",
    "#BE185D",
    "#4F46E5",
]

CARGOS_CONFIG = [
    {"id": "presidente", "cd": 1, "nome": "Presidente", "turnos": [1, 2], "top_n": 20, "fonte": "br"},
    {"id": "governador", "cd": 3, "nome": "Governador", "turnos": [1], "top_n": 20, "fonte": "rj"},
    {"id": "senador", "cd": 5, "nome": "Senador (2 vagas)", "turnos": [1], "top_n": 20, "fonte": "rj"},
    {"id": "dep_federal", "cd": 6, "nome": "Deputado Federal", "turnos": [1], "top_n": 35, "fonte": "rj"},
    {"id": "dep_estadual", "cd": 7, "nome": "Deputado Estadual", "turnos": [1], "top_n": 35, "fonte": "rj"},
]


def normalizar_nome(texto: str) -> str:
    s = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode("ascii")
    return " ".join(s.upper().replace("-", " ").replace("'", " ").split())


def formatar_nome_proprio(texto: str) -> str:
    minusculas = {"da", "de", "do", "das", "dos", "e", "em", "na", "no"}
    partes = texto.strip().lower().split()
    out = []
    for i, p in enumerate(partes):
        if i > 0 and p in minusculas:
            out.append(p)
        else:
            out.append(p.capitalize())
    return " ".join(out)


def calcular_centroide_geojson(geom: dict[str, Any]) -> tuple[float, float]:
    """Calcula o centroide aproximado (lon, lat) usando a caixa envolvente do maior anel."""
    tipo = geom["type"]
    aneis: list[list[list[float]]] = []
    if tipo == "Polygon":
        aneis.append(geom["coordinates"][0])
    elif tipo == "MultiPolygon":
        for poly in geom["coordinates"]:
            aneis.append(poly[0])
    maior = max(aneis, key=len)
    lons = [pt[0] for pt in maior]
    lats = [pt[1] for pt in maior]
    return round((min(lons) + max(lons)) / 2, 5), round((min(lats) + max(lats)) / 2, 5)


def arredondar_coords(obj: Any, casas: int = 4) -> Any:
    if isinstance(obj, list):
        if obj and isinstance(obj[0], (int, float)):
            return [round(float(x), casas) for x in obj]
        return [arredondar_coords(x, casas) for x in obj]
    return obj


def cor_do_candidato(partido: str, indice: int, cd_cargo: int, numero: int) -> str:
    # Em Senador, dois candidatos do PL (221 e 222) foram eleitos; diferencia o segundo tom
    if cd_cargo == 5 and numero == 222:
        return "#0E7490"
    if partido in COR_PARTIDO:
        return COR_PARTIDO[partido]
    return PALETA_RESERVA[indice % len(PALETA_RESERVA)]


def carregar_municipios_ibge(con: duckdb.DuckDBPyConnection) -> tuple[dict[str, MunicipioMeta], dict[int, str], dict[str, Any]]:
    ibge_loc = json.loads((BRUTOS / "ibge_municipios_rj.json").read_text(encoding="utf-8"))
    ibge_pop_raw = json.loads((BRUTOS / "ibge_populacao_rj_2022.json").read_text(encoding="utf-8"))
    ibge_pib_raw = json.loads((BRUTOS / "ibge_pib_rj.json").read_text(encoding="utf-8"))
    malha = json.loads((BRUTOS / "malha_rj_municipios.geojson").read_text(encoding="utf-8"))

    pop_map = {
        str(s["localidade"]["id"]): int(s["serie"]["2022"])
        for s in ibge_pop_raw[0]["resultados"][0]["series"]
    }
    pib_map = {}
    for s in ibge_pib_raw[0]["resultados"][0]["series"]:
        ano = next(iter(s["serie"].keys()))
        pib_map[str(s["localidade"]["id"])] = float(s["serie"][ano])

    centroides = {}
    for feat in malha["features"]:
        cod = str(feat["properties"]["codarea"])
        centroides[cod] = calcular_centroide_geojson(feat["geometry"])

    ibge_por_norm = {}
    for m in ibge_loc:
        cod = str(m["id"])
        ibge_por_norm[normalizar_nome(m["nome"])] = {
            "cod_ibge": cod,
            "nome": m["nome"],
            "mesorregiao": m["microrregiao"]["mesorregiao"]["nome"],
            "regiao_imediata": m["regiao-imediata"]["nome"],
        }

    p_det_rj = (EXT / "detalhe_votacao_munzona_2026_RJ.csv").as_posix()
    tse_muns = con.sql(
        f"SELECT DISTINCT CAST(CD_MUNICIPIO AS INT), NM_MUNICIPIO FROM read_csv('{p_det_rj}', delim=';', encoding='latin-1', header=true)"
    ).fetchall()

    municipios: dict[str, MunicipioMeta] = {}
    tse_para_ibge: dict[int, str] = {}

    for cd_tse, nm_tse in tse_muns:
        info = ibge_por_norm[normalizar_nome(nm_tse)]
        cod_ibge = info["cod_ibge"]
        pop = pop_map[cod_ibge]
        pib_mil = pib_map[cod_ibge]
        lon, lat = centroides[cod_ibge]
        meta = MunicipioMeta(
            cod_ibge=cod_ibge,
            cod_tse=cd_tse,
            nome=info["nome"],
            mesorregiao=info["mesorregiao"],
            regiao_imediata=info["regiao_imediata"],
            populacao_2022=pop,
            pib_mil_2023=round(pib_mil, 2),
            pib_per_capita=round((pib_mil * 1000.0) / pop, 2),
            lon=lon,
            lat=lat,
        )
        municipios[cod_ibge] = meta
        tse_para_ibge[cd_tse] = cod_ibge

    assert len(municipios) == 92, f"Esperados 92 municípios, encontrados {len(municipios)}"

    # Enriquecer e compactar malha GeoJSON
    for feat in malha["features"]:
        cod = str(feat["properties"]["codarea"])
        m = municipios[cod]
        feat["id"] = int(cod)
        feat["properties"] = {
            "cod_ibge": cod,
            "nome": m.nome,
            "mesorregiao": m.mesorregiao,
            "pop": m.populacao_2022,
            "pib_pc": m.pib_per_capita,
            "lon": m.lon,
            "lat": m.lat,
        }
        feat["geometry"]["coordinates"] = arredondar_coords(feat["geometry"]["coordinates"], 4)

    return municipios, tse_para_ibge, malha


def carregar_candidatos(con: duckdb.DuckDBPyConnection) -> dict[tuple[int, int], dict[str, Any]]:
    p_rj = (EXT / "consulta_cand_2026_RJ.csv").as_posix()
    p_br = (EXT / "consulta_cand_2026_BR.csv").as_posix()

    rows_rj = con.sql(
        f"""
        SELECT CD_CARGO, NR_CANDIDATO, NM_URNA_CANDIDATO, SG_PARTIDO,
               STRING_AGG(DISTINCT DS_SIT_TOT_TURNO, ' / ') AS situacoes,
               BOOL_OR(DS_SIT_TOT_TURNO = 'ELEITO' OR DS_SIT_TOT_TURNO LIKE 'ELEITO%') AS eleito,
               BOOL_OR(DS_SIT_TOT_TURNO = '2º TURNO') AS seg_turno,
               BOOL_AND(DS_SIT_TOT_TURNO IN ('#NULO', '#NE')) AS anulado_cand
        FROM read_csv('{p_rj}', delim=';', encoding='latin-1', header=true)
        WHERE CD_CARGO IN (3, 5, 6, 7)
        GROUP BY 1, 2, 3, 4
        """
    ).fetchall()

    rows_br = con.sql(
        f"""
        SELECT CD_CARGO, NR_CANDIDATO, NM_URNA_CANDIDATO, SG_PARTIDO,
               STRING_AGG(DISTINCT DS_SIT_TOT_TURNO, ' / ') AS situacoes,
               BOOL_OR(DS_SIT_TOT_TURNO = 'ELEITO') AS eleito,
               BOOL_OR(DS_SIT_TOT_TURNO = '2º TURNO') AS seg_turno,
               BOOL_AND(DS_SIT_TOT_TURNO IN ('#NULO', '#NE')) AS anulado_cand
        FROM read_csv('{p_br}', delim=';', encoding='latin-1', header=true)
        WHERE CD_CARGO = 1
        GROUP BY 1, 2, 3, 4
        """
    ).fetchall()

    cand_map: dict[tuple[int, int], dict[str, Any]] = {}
    for cd_cargo, nr, nm_urna, partido, situacoes, eleito, seg_turno, anulado_cand in rows_rj + rows_br:
        chave = (int(cd_cargo), int(nr))
        # Se houver substituição no mesmo número (ex: 28 no PRTB), prefere o candidato não anulado
        if chave in cand_map and not cand_map[chave]["anulado_cand"] and anulado_cand:
            continue
        if eleito:
            sit = "ELEITO"
        elif seg_turno:
            sit = "2º TURNO"
        elif anulado_cand:
            sit = "ANULADO"
        else:
            sit = "NÃO ELEITO"
        cand_map[chave] = {
            "numero": int(nr),
            "nome": formatar_nome_proprio(str(nm_urna)),
            "partido": str(partido).strip(),
            "situacao": sit,
            "anulado_cand": bool(anulado_cand),
        }
    return cand_map


def por_votos(par: tuple[int, int]) -> tuple[int, int]:
    """Mais votado primeiro; no empate, o menor número, para a base sair igual a cada rodada."""
    return -par[1], par[0]


def conferir_validos(con: duckdb.DuckDBPyConnection, anulados: set[tuple[int, int]]) -> None:
    """Em cada cidade, os votos por seção sem os anulados têm de dar os válidos nominais do TSE."""
    con.execute("CREATE OR REPLACE TEMP TABLE anulados (cd_cargo INT, nr INT)")
    con.executemany("INSERT INTO anulados VALUES (?, ?)", sorted(anulados))
    linhas = con.execute(
        """
        SELECT d.turno, d.cd_cargo, d.cd_mun, d.validos_nom, COALESCE(SUM(v.votos), 0) AS por_secao
        FROM detalhe_mun d
        LEFT JOIN votos_local v
          ON v.turno = d.turno AND v.cd_cargo = d.cd_cargo AND v.cd_mun = d.cd_mun
         AND v.nr_votavel NOT IN (95, 96, 97)
         AND (v.cd_cargo NOT IN (6, 7) OR v.nr_votavel >= 100)
         AND NOT EXISTS (SELECT 1 FROM anulados a WHERE a.cd_cargo = v.cd_cargo AND a.nr = v.nr_votavel)
        WHERE d.cd_cargo IN (1, 3, 5, 6, 7)
        GROUP BY ALL
        """
    ).fetchall()
    erradas = [linha for linha in linhas if linha[3] != linha[4]]
    if not linhas or erradas:
        raise SystemExit(f"Válidos não batem com o TSE em {len(erradas)} de {len(linhas)} cidades/cargos: {erradas[:5]}")
    print(f"    Válidos nominais iguais aos do TSE em {len(linhas)} de {len(linhas)} cidades/cargos")


def carregar_locais_votacao(
    con: duckdb.DuckDBPyConnection,
    tse_para_ibge: dict[int, str],
    municipios: dict[str, MunicipioMeta],
) -> tuple[dict[str, LocalVotacao], list[dict[str, Any]], int]:
    p_loc = (EXT / "eleitorado_local_votacao_2026_RJ.csv").as_posix()
    rows = con.sql(
        f"""
        SELECT
            CAST(CD_MUNICIPIO AS INT) AS cd_mun,
            CAST(NR_ZONA AS INT) AS zona,
            CAST(NR_LOCAL_VOTACAO AS INT) AS nr_local,
            ANY_VALUE(NM_LOCAL_VOTACAO) AS nome,
            ANY_VALUE(NM_BAIRRO) AS bairro,
            ANY_VALUE(DS_ENDERECO) AS endereco,
            AVG(CASE
                WHEN TRY_CAST(REPLACE(NR_LATITUDE, ',', '.') AS DOUBLE) BETWEEN {LAT_MIN_RJ} AND {LAT_MAX_RJ}
                THEN TRY_CAST(REPLACE(NR_LATITUDE, ',', '.') AS DOUBLE)
            END) AS lat,
            AVG(CASE
                WHEN TRY_CAST(REPLACE(NR_LONGITUDE, ',', '.') AS DOUBLE) BETWEEN {LON_MIN_RJ} AND {LON_MAX_RJ}
                THEN TRY_CAST(REPLACE(NR_LONGITUDE, ',', '.') AS DOUBLE)
            END) AS lon,
            ANY_VALUE(NR_LATITUDE) AS raw_lat,
            ANY_VALUE(NR_LONGITUDE) AS raw_lon,
            SUM(TRY_CAST(QT_ELEITOR_SECAO AS BIGINT)) AS aptos,
            COUNT(DISTINCT NR_SECAO) AS secoes
        FROM read_csv('{p_loc}', delim=';', encoding='latin-1', header=true, all_varchar=true)
        WHERE NR_TURNO = '1'
        GROUP BY 1, 2, 3
        ORDER BY 1, 2, 3
        """
    ).fetchall()

    locais_validos: dict[str, LocalVotacao] = {}
    rejeitados: list[dict[str, Any]] = []

    for cd_mun, zona, nr_local, nome, bairro, endereco, lat, lon, raw_lat, raw_lon, aptos, secoes in rows:
        cod_ibge = tse_para_ibge[cd_mun]
        lid = f"{cd_mun}_{zona}_{nr_local}"
        if lat is None or lon is None:
            rejeitados.append(
                {
                    "id": lid,
                    "cod_ibge": cod_ibge,
                    "municipio": municipios[cod_ibge].nome,
                    "zona": zona,
                    "nr_local": nr_local,
                    "nome": str(nome),
                    "bairro": str(bairro),
                    "raw_lat": raw_lat,
                    "raw_lon": raw_lon,
                    "aptos": int(aptos or 0),
                    "motivo": "Coordenada ausente ou fora do bounding box do Estado do RJ",
                }
            )
            continue
        locais_validos[lid] = LocalVotacao(
            id=lid,
            cod_ibge=cod_ibge,
            cod_tse=cd_mun,
            municipio=municipios[cod_ibge].nome,
            zona=zona,
            nr_local=nr_local,
            nome=formatar_nome_proprio(str(nome)),
            bairro=formatar_nome_proprio(str(bairro or "Não informado")),
            endereco=formatar_nome_proprio(str(endereco or "Não informado")),
            lat=round(float(lat), 6),
            lon=round(float(lon), 6),
            aptos=int(aptos or 0),
            secoes=int(secoes or 1),
        )

    return locais_validos, rejeitados, len(rows)


def main() -> None:
    t0 = time.perf_counter()
    con = duckdb.connect(str(PROC / "eleicoes_rj_2026.duckdb"))

    print("1/6 Carregando municípios e indicadores IBGE...")
    municipios, tse_para_ibge, malha = carregar_municipios_ibge(con)
    (OUT / "malha_rj.geojson").write_text(json.dumps(malha, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    print("2/6 Carregando cadastro de candidatos TSE...")
    cand_map = carregar_candidatos(con)

    print("3/6 Auditando e geocodificando locais de votação (RJ)...")
    locais_validos, locais_rejeitados, total_locais_tse = carregar_locais_votacao(con, tse_para_ibge, municipios)
    (PROC / "locais_rejeitados_geo.json").write_text(
        json.dumps(locais_rejeitados, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"    Locais TSE: {total_locais_tse} | Válidos: {len(locais_validos)} | Rejeitados geo: {len(locais_rejeitados)}")

    print("4/6 Criando tabelas agregadas no DuckDB (votos por município e por local de votação)...")
    p_sec_rj = (EXT / "votacao_secao_2026_RJ.csv").as_posix()
    p_sec_br = (EXT / "votacao_secao_2026_BR.csv").as_posix()
    p_det_rj = (EXT / "detalhe_votacao_munzona_2026_RJ.csv").as_posix()
    p_det_br = (EXT / "detalhe_votacao_munzona_2026_BR.csv").as_posix()

    con.sql(
        f"""
        CREATE OR REPLACE TABLE votos_local AS
        SELECT
            CAST(NR_TURNO AS INT) AS turno,
            CAST(CD_CARGO AS INT) AS cd_cargo,
            CAST(CD_MUNICIPIO AS INT) AS cd_mun,
            CAST(NR_ZONA AS INT) AS zona,
            CAST(NR_LOCAL_VOTACAO AS INT) AS nr_local,
            CAST(NR_VOTAVEL AS INT) AS nr_votavel,
            ANY_VALUE(NM_VOTAVEL) AS nm_votavel,
            SUM(CAST(QT_VOTOS AS BIGINT)) AS votos
        FROM read_csv('{p_sec_br}', delim=';', encoding='latin-1', header=true)
        WHERE SG_UF = 'RJ'
        GROUP BY 1, 2, 3, 4, 5, 6
        UNION ALL
        SELECT
            CAST(NR_TURNO AS INT) AS turno,
            CAST(CD_CARGO AS INT) AS cd_cargo,
            CAST(CD_MUNICIPIO AS INT) AS cd_mun,
            CAST(NR_ZONA AS INT) AS zona,
            CAST(NR_LOCAL_VOTACAO AS INT) AS nr_local,
            CAST(NR_VOTAVEL AS INT) AS nr_votavel,
            ANY_VALUE(NM_VOTAVEL) AS nm_votavel,
            SUM(CAST(QT_VOTOS AS BIGINT)) AS votos
        FROM read_csv('{p_sec_rj}', delim=';', encoding='latin-1', header=true)
        GROUP BY 1, 2, 3, 4, 5, 6
        """
    )

    con.sql(
        f"""
        CREATE OR REPLACE TABLE detalhe_mun AS
        SELECT
            CAST(NR_TURNO AS INT) AS turno,
            CAST(CD_CARGO AS INT) AS cd_cargo,
            CAST(CD_MUNICIPIO AS INT) AS cd_mun,
            SUM(CAST(QT_APTOS AS BIGINT)) AS aptos,
            SUM(CAST(QT_COMPARECIMENTO AS BIGINT)) AS comp,
            SUM(CAST(QT_ABSTENCOES AS BIGINT)) AS abst,
            SUM(CAST(QT_VOTOS_NOMINAIS_VALIDOS AS BIGINT)) AS validos_nom,
            SUM(CAST(QT_VOTOS_LEG_VALIDOS AS BIGINT)) AS legenda_val,
            SUM(CAST(QT_VOTOS_BRANCOS AS BIGINT)) AS brancos,
            SUM(CAST(QT_TOTAL_VOTOS_NULOS AS BIGINT)) AS nulos_total,
            SUM(CAST(QT_VOTOS_NULOS_TECNICOS AS BIGINT) + CAST(QT_TOTAL_VOTOS_ANULADOS AS BIGINT) + CAST(QT_TOTAL_VOTOS_ANUL_SUBJUD AS BIGINT)) AS nulos_tec
        FROM (
            SELECT NR_TURNO, CD_CARGO, CD_MUNICIPIO, QT_APTOS, QT_COMPARECIMENTO, QT_ABSTENCOES,
                   QT_VOTOS_NOMINAIS_VALIDOS, QT_VOTOS_LEG_VALIDOS, QT_VOTOS_BRANCOS,
                   QT_TOTAL_VOTOS_NULOS, QT_VOTOS_NULOS_TECNICOS, QT_TOTAL_VOTOS_ANULADOS, QT_TOTAL_VOTOS_ANUL_SUBJUD
            FROM read_csv('{p_det_br}', delim=';', encoding='latin-1', header=true)
            WHERE SG_UF = 'RJ'
            UNION ALL
            SELECT NR_TURNO, CD_CARGO, CD_MUNICIPIO, QT_APTOS, QT_COMPARECIMENTO, QT_ABSTENCOES,
                   QT_VOTOS_NOMINAIS_VALIDOS, QT_VOTOS_LEG_VALIDOS, QT_VOTOS_BRANCOS,
                   QT_TOTAL_VOTOS_NULOS, QT_VOTOS_NULOS_TECNICOS, QT_TOTAL_VOTOS_ANULADOS, QT_TOTAL_VOTOS_ANUL_SUBJUD
            FROM read_csv('{p_det_rj}', delim=';', encoding='latin-1', header=true)
        )
        GROUP BY 1, 2, 3
        """
    )

    # Identificar candidatos com votos anulados sub judice (nulo técnico) em majoritários:
    # Em 2026 RJ, Garotinho (10, Governador) e Pablo Marçal (28, Presidente) têm votos computados como nulo técnico no detalhe.
    # Conferimos diretamente pelo cadastro (anulado_cand) + verificação de diferença em Governador (nr 10).
    anulados_tecnicos_set: set[tuple[int, int]] = set()
    for (cd_c, nr), cinfo in cand_map.items():
        if cinfo["anulado_cand"]:
            anulados_tecnicos_set.add((cd_c, nr))

    # Detectar automaticamente qualquer candidato em Governador/Senador cujo total iguala nulos_tec do estado
    for cd_c in (1, 3, 5):
        ntec = con.sql(f"SELECT COALESCE(SUM(nulos_tec), 0) FROM detalhe_mun WHERE cd_cargo={cd_c} AND turno=1").fetchone()[0]
        if ntec > 0:
            cands_v = con.sql(
                f"SELECT nr_votavel, SUM(votos) AS v FROM votos_local WHERE cd_cargo={cd_c} AND turno=1 AND nr_votavel NOT IN (95,96,97) GROUP BY 1"
            ).fetchall()
            for nr, v in cands_v:
                if v == ntec:
                    anulados_tecnicos_set.add((cd_c, int(nr)))

    # Em deputado o TSE só publica o total anulado por zona; quem são vem de achar_anulados.py.
    cd_por_nome = {"deputado federal": 6, "deputado estadual": 7}
    lista_deputados = json.loads(Path(__file__).with_name("anulados_deputados.json").read_text(encoding="utf-8"))
    for nome_cargo, numeros in lista_deputados.items():
        anulados_tecnicos_set |= {(cd_por_nome[nome_cargo], int(nr)) for nr in numeros}

    print("    Candidatos com votos anulados detectados:", len(anulados_tecnicos_set))
    conferir_validos(con, anulados_tecnicos_set)

    print("5/6 Construindo resumo estadual, municipal e reconciliação oficial...")
    reconciliacao_lista: list[ReconciliacaoCargo] = []
    cargos_out: dict[str, Any] = {}

    # Estrutura para guardar resumo compacto por local de votação (para o GeoJSON de 5.058 escolas)
    locais_resumo_majoritario: dict[str, dict[str, Any]] = defaultdict(dict)
    # Estrutura particionada por município para drill-down completo (bairros + escolas + todos os cargos)
    drilldown_municipios: dict[str, dict[str, Any]] = {
        cod_ibge: {
            "cod_ibge": cod_ibge,
            "nome": m.nome,
            "mesorregiao": m.mesorregiao,
            "regiao_imediata": m.regiao_imediata,
            "populacao_2022": m.populacao_2022,
            "pib_per_capita": m.pib_per_capita,
            "bairros": {},
            "locais": {},
        }
        for cod_ibge, m in municipios.items()
    }

    for cfg in CARGOS_CONFIG:
        cid = cfg["id"]
        cd = cfg["cd"]
        top_n = cfg["top_n"]

        # Totais estaduais por candidato (T1 e T2)
        cands_t1_rows = con.sql(
            f"""
            SELECT nr_votavel, ANY_VALUE(nm_votavel), SUM(votos) AS v
            FROM votos_local
            WHERE cd_cargo = {cd} AND turno = 1
              AND nr_votavel NOT IN (95, 96, 97)
              AND (cd_cargo NOT IN (6, 7) OR nr_votavel >= 100)
            GROUP BY 1
            ORDER BY v DESC, nr_votavel
            """
        ).fetchall()

        cands_t2_map: dict[int, int] = {}
        if 2 in cfg["turnos"]:
            for nr, v in con.sql(
                f"""
                SELECT nr_votavel, SUM(votos) AS v
                FROM votos_local
                WHERE cd_cargo = {cd} AND turno = 2 AND nr_votavel NOT IN (95, 96, 97)
                GROUP BY 1
                """
            ).fetchall():
                cands_t2_map[int(nr)] = int(v)

        # Totais oficiais estaduais por turno
        totais_estado_turno: dict[int, dict[str, int]] = {}
        for t in cfg["turnos"]:
            det_row = con.sql(
                f"""
                SELECT COUNT(DISTINCT cd_mun), SUM(aptos), SUM(comp), SUM(abst),
                       SUM(validos_nom), SUM(legenda_val), SUM(brancos), SUM(nulos_total), SUM(nulos_tec)
                FROM detalhe_mun
                WHERE cd_cargo = {cd} AND turno = {t}
                """
            ).fetchone()
            sec_total = con.sql(
                f"SELECT SUM(votos) FROM votos_local WHERE cd_cargo = {cd} AND turno = {t}"
            ).fetchone()[0]

            muns_cnt, aptos_of, comp_of, abst_of, val_nom_of, leg_of, br_of, nul_of, ntec_of = [
                int(x or 0) for x in det_row
            ]
            # Em Senador (2 vagas), o total de votos de urna = 2 * comparecimento
            esperado_secoes = comp_of * 2 if cd == 5 else comp_of
            dif_total = int(sec_total) - esperado_secoes
            nota = (
                "Votação de 2 vagas por eleitor (total de votos = 2× comparecimento)."
                if cd == 5
                else (
                    f"Inclui {ntec_of:,} votos anulados, que o TSE soma aos nulos.".replace(",", ".")
                    if ntec_of > 0
                    else "Reconciliação exata entre boletins por seção e totalização oficial por município/zona."
                )
            )
            rec = ReconciliacaoCargo(
                cargo_id=cid,
                cargo_nome=cfg["nome"],
                turno=t,
                municipios_count=muns_cnt,
                aptos_oficial=aptos_of,
                comparecimento_oficial=comp_of,
                abstencao_oficial=abst_of,
                brancos_oficial=br_of,
                nulos_oficial=nul_of,
                validos_nominais_oficial=val_nom_of,
                legenda_oficial=leg_of,
                anulados_sub_judice=ntec_of,
                total_votos_secoes=int(sec_total),
                diferenca_total=dif_total,
                nota=nota,
                status="OK" if abs(dif_total) <= (100 if cd == 5 else 0) else "ALERTA",
            )
            reconciliacao_lista.append(rec)
            totais_estado_turno[t] = {
                "aptos": aptos_of,
                "comp": comp_of,
                "abst": abst_of,
                "validos": val_nom_of + leg_of,
                "validos_nom": val_nom_of,
                "legenda": leg_of,
                "brancos": br_of,
                "nulos": nul_of,
                "anulados_tec": ntec_of,
            }

        # Montar lista de candidatos validados (top_n)
        cands_validados: list[CandidatoMeta] = []
        top_numeros: set[int] = set()
        denom_t1 = totais_estado_turno[1]["validos_nom"] or 1
        denom_t2 = totais_estado_turno[2]["validos_nom"] if 2 in totais_estado_turno else None

        for idx, (nr, nm_raw, v_t1) in enumerate(cands_t1_rows[:top_n]):
            nr_i = int(nr)
            top_numeros.add(nr_i)
            info = cand_map.get((cd, nr_i))
            eh_anulado = (cd, nr_i) in anulados_tecnicos_set
            nome_urna = info["nome"] if info else formatar_nome_proprio(str(nm_raw))
            partido = info["partido"] if info else "S/P"
            situacao = "ANULADO" if eh_anulado else (info["situacao"] if info else "NÃO ELEITO")
            cor = "#64748B" if eh_anulado else cor_do_candidato(partido, idx, cd, nr_i)
            v_t2 = cands_t2_map.get(nr_i) if 2 in cfg["turnos"] else None
            cands_validados.append(
                CandidatoMeta(
                    numero=nr_i,
                    nome=nome_urna,
                    partido=partido,
                    situacao=situacao,
                    anulado=eh_anulado,
                    cor=cor,
                    votos_estado_t1=int(v_t1),
                    pct_estado_t1=round(0.0 if eh_anulado else (int(v_t1) * 100.0 / denom_t1), 2),
                    votos_estado_t2=v_t2,
                    pct_estado_t2=round((v_t2 * 100.0 / denom_t2), 2) if (v_t2 is not None and denom_t2) else None,
                )
            )

        # Resultados por município e turno
        turnos_mun_out: dict[str, dict[str, Any]] = {}
        for t in cfg["turnos"]:
            det_muns = {
                tse_para_ibge[int(r[0])]: {
                    "aptos": int(r[1]),
                    "comp": int(r[2]),
                    "abst": int(r[3]),
                    "validos_nom": int(r[4]),
                    "legenda": int(r[5]),
                    "brancos": int(r[6]),
                    "nulos": int(r[7]),
                    "anulados_tec": int(r[8]),
                }
                for r in con.sql(
                    f"""
                    SELECT cd_mun, aptos, comp, abst, validos_nom, legenda_val, brancos, nulos_total, nulos_tec
                    FROM detalhe_mun
                    WHERE cd_cargo = {cd} AND turno = {t}
                    """
                ).fetchall()
            }

            votos_mun_rows = con.sql(
                f"""
                SELECT cd_mun, nr_votavel, SUM(votos) AS v
                FROM votos_local
                WHERE cd_cargo = {cd} AND turno = {t}
                  AND nr_votavel NOT IN (95, 96, 97)
                  AND (cd_cargo NOT IN (6, 7) OR nr_votavel >= 100)
                GROUP BY 1, 2
                """
            ).fetchall()

            votos_por_mun: dict[str, dict[int, int]] = defaultdict(dict)
            for cd_m, nr_v, v in votos_mun_rows:
                ibge = tse_para_ibge[int(cd_m)]
                votos_por_mun[ibge][int(nr_v)] = int(v)

            mun_dict: dict[str, Any] = {}
            for cod_ibge in sorted(municipios.keys()):
                dm = det_muns[cod_ibge]
                vm = votos_por_mun[cod_ibge]
                # Filtra anulados técnicos para definir vencedor válido oficial
                validos_ordenados = sorted(
                    ((nr, v) for nr, v in vm.items() if (cd, nr) not in anulados_tecnicos_set),
                    key=por_votos,
                )
                denom = dm["validos_nom"] or sum(v for _, v in validos_ordenados) or 1
                vencedor = validos_ordenados[0][0] if validos_ordenados else 0
                v1 = validos_ordenados[0][1] if validos_ordenados else 0
                segundo = validos_ordenados[1][0] if len(validos_ordenados) > 1 else 0
                v2 = validos_ordenados[1][1] if len(validos_ordenados) > 1 else 0
                pct1 = round(v1 * 100.0 / denom, 2)
                pct2 = round(v2 * 100.0 / denom, 2)
                # Índice HHI de concentração eleitoral (0 a 10000)
                hhi = round(sum(((v / denom) * 100.0) ** 2 for _, v in validos_ordenados), 1)
                abst_pct = round(dm["abst"] * 100.0 / dm["aptos"], 2) if dm["aptos"] else 0.0
                bn_denom = (dm["comp"] * 2) if cd == 5 else dm["comp"]
                bn_pct = round((dm["brancos"] + dm["nulos"]) * 100.0 / bn_denom, 2) if bn_denom else 0.0

                mun_dict[cod_ibge] = {
                    "aptos": dm["aptos"],
                    "comp": dm["comp"],
                    "abst": dm["abst"],
                    "abst_pct": abst_pct,
                    "brancos": dm["brancos"],
                    "nulos": dm["nulos"],
                    "bn_pct": bn_pct,
                    "validos": dm["validos_nom"],
                    "legenda": dm["legenda"],
                    "vencedor": vencedor,
                    "segundo": segundo,
                    "pct_vencedor": pct1,
                    "margem_pp": round(pct1 - pct2, 2),
                    "hhi": hhi,
                    "votos": {str(nr): vm[nr] for nr in top_numeros if nr in vm},
                }
            turnos_mun_out[str(t)] = mun_dict

        # Swing 1º -> 2º turno para Presidente
        swing_out: dict[str, Any] = {}
        if cid == "presidente":
            m1 = turnos_mun_out["1"]
            m2 = turnos_mun_out["2"]
            for cod_ibge in sorted(municipios.keys()):
                d1, d2 = m1[cod_ibge], m2[cod_ibge]
                p1_13 = d1["votos"].get("13", 0) * 100.0 / (d1["validos"] or 1)
                p2_13 = d2["votos"].get("13", 0) * 100.0 / (d2["validos"] or 1)
                p1_22 = d1["votos"].get("22", 0) * 100.0 / (d1["validos"] or 1)
                p2_22 = d2["votos"].get("22", 0) * 100.0 / (d2["validos"] or 1)
                # Margem líquida pró-Lula (positivo = ganho relativo Lula, negativo = ganho relativo Flávio)
                delta_lula = round(p2_13 - p1_13, 2)
                delta_flavio = round(p2_22 - p1_22, 2)
                swing_out[cod_ibge] = {
                    "delta_13_pp": delta_lula,
                    "delta_22_pp": delta_flavio,
                    "swing_liquido_pp": round(delta_lula - delta_flavio, 2),
                    "delta_abst_pp": round(d2["abst_pct"] - d1["abst_pct"], 2),
                    "delta_bn_pp": round(d2["bn_pct"] - d1["bn_pct"], 2),
                    "virou": d1["vencedor"] != d2["vencedor"],
                }

        cargos_out[cid] = {
            "id": cid,
            "cd_cargo": cd,
            "nome": cfg["nome"],
            "turnos": cfg["turnos"],
            "totais_estado": {str(k): v for k, v in totais_estado_turno.items()},
            "candidatos": [c.model_dump() for c in cands_validados],
            "municipios": turnos_mun_out,
            "swing": swing_out if swing_out else None,
        }

        # Agregar por local de votação para o GeoJSON (cargos majoritários) e para o drill-down por município (todos)
        chave_turnos = [(cid, t) for t in cfg["turnos"]]
        for _, t in chave_turnos:
            chave_ct = f"{cid}_t{t}"
            rows_loc = con.sql(
                f"""
                SELECT cd_mun, zona, nr_local, nr_votavel, votos
                FROM votos_local
                WHERE cd_cargo = {cd} AND turno = {t}
                """
            ).fetchall()

            por_local: dict[str, dict[int, int]] = defaultdict(dict)
            for cd_m, z, nl, nrv, v in rows_loc:
                lid = f"{cd_m}_{z}_{nl}"
                por_local[lid][int(nrv)] = int(v)

            # Agregação de bairros por município
            bairros_acc: dict[tuple[str, str], dict[str, Any]] = defaultdict(
                lambda: {"locais": 0, "aptos": 0, "validos": 0, "brancos": 0, "nulos": 0, "votos": defaultdict(int)}
            )

            for lid, loc_meta in locais_validos.items():
                vl = por_local.get(lid)
                if not vl:
                    continue
                br = vl.get(95, 0)
                nu = vl.get(96, 0) + vl.get(97, 0)
                nom_validos_dict = {
                    nr: v
                    for nr, v in vl.items()
                    if nr not in (95, 96, 97)
                    and (cd not in (6, 7) or nr >= 100)
                    and (cd, nr) not in anulados_tecnicos_set
                }
                validos_loc = sum(nom_validos_dict.values())
                ord_loc = sorted(nom_validos_dict.items(), key=por_votos)
                venc = ord_loc[0][0] if ord_loc else 0
                pct1 = round(ord_loc[0][1] * 100.0 / validos_loc, 2) if (ord_loc and validos_loc) else 0.0
                pct2 = round(ord_loc[1][1] * 100.0 / validos_loc, 2) if (len(ord_loc) > 1 and validos_loc) else 0.0
                margem = round(pct1 - pct2, 2)
                comp_loc = sum(vl.values())  # todo voto da urna: inclui anulados e, em deputado, legenda
                if cd == 5:
                    comp_loc = comp_loc // 2

                # Top 6 candidatos do local para drill-down
                top_local = {str(nr): v for nr, v in ord_loc[:6]}
                # Também garante votos de candidatos principais em majoritários
                if cd in (1, 3, 5):
                    locais_resumo_majoritario[lid][chave_ct] = {
                        "w": venc,
                        "p": pct1,
                        "m": margem,
                        "v": validos_loc,
                        "c": comp_loc,
                        "bn": round((br + nu) * 100.0 / (comp_loc * (2 if cd == 5 else 1)), 1) if comp_loc else 0.0,
                        "t": {str(nr): vl[nr] for nr in top_numeros if nr in vl and vl[nr] > 0},
                    }

                # Drill-down do município
                dm_entry = drilldown_municipios[loc_meta.cod_ibge]
                if lid not in dm_entry["locais"]:
                    dm_entry["locais"][lid] = {
                        "id": lid,
                        "nome": loc_meta.nome,
                        "bairro": loc_meta.bairro,
                        "endereco": loc_meta.endereco,
                        "zona": loc_meta.zona,
                        "aptos": loc_meta.aptos,
                        "secoes": loc_meta.secoes,
                        "lon": loc_meta.lon,
                        "lat": loc_meta.lat,
                        "resultados": {},
                    }
                dm_entry["locais"][lid]["resultados"][chave_ct] = {
                    "w": venc,
                    "p": pct1,
                    "m": margem,
                    "v": validos_loc,
                    "c": comp_loc,
                    "br": br,
                    "nu": nu,
                    "top": top_local,
                }

                # Acumula bairro
                bkey = (loc_meta.cod_ibge, loc_meta.bairro)
                b_acc = bairros_acc[bkey]
                b_acc["locais"] += 1
                b_acc["aptos"] += loc_meta.aptos
                b_acc["validos"] += validos_loc
                b_acc["brancos"] += br
                b_acc["nulos"] += nu
                for nr, v in nom_validos_dict.items():
                    if nr in top_numeros:
                        b_acc["votos"][nr] += v

            # Consolida bairros no drill-down de cada município para este (cargo, turno)
            for (cod_ibge, bairro_nome), b_acc in bairros_acc.items():
                dm_entry = drilldown_municipios[cod_ibge]
                if bairro_nome not in dm_entry["bairros"]:
                    dm_entry["bairros"][bairro_nome] = {
                        "bairro": bairro_nome,
                        "locais": b_acc["locais"],
                        "aptos": b_acc["aptos"],
                        "resultados": {},
                    }
                ord_b = sorted(b_acc["votos"].items(), key=por_votos)
                vb = b_acc["validos"] or 1
                w_b = ord_b[0][0] if ord_b else 0
                p1_b = round(ord_b[0][1] * 100.0 / vb, 2) if ord_b else 0.0
                p2_b = round(ord_b[1][1] * 100.0 / vb, 2) if len(ord_b) > 1 else 0.0
                dm_entry["bairros"][bairro_nome]["resultados"][chave_ct] = {
                    "w": w_b,
                    "p": p1_b,
                    "m": round(p1_b - p2_b, 2),
                    "v": b_acc["validos"],
                    "top": {str(nr): v for nr, v in ord_b[:6]},
                }

    print("6/6 Exportando JSONs otimizados, GeoJSON de locais e relatório de auditoria...")
    # 1. resumo_cargos.json
    resumo_payload = {
        "gerado_em": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "municipios_meta": {k: v.model_dump() for k, v in sorted(municipios.items())},
        "cargos": cargos_out,
    }
    (OUT / "resumo_cargos.json").write_text(
        json.dumps(resumo_payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )

    # 2. locais_rj.geojson (pontos georreferenciados para camada WebGL do MapLibre)
    features_locais = []
    for lid, loc in locais_validos.items():
        rm = locais_resumo_majoritario.get(lid)
        if not rm:
            continue
        p1 = rm.get("presidente_t1", {})
        p2 = rm.get("presidente_t2", {})
        gov = rm.get("governador_t1", {})
        sen = rm.get("senador_t1", {})

        # Swing no local (Presidente T1 -> T2)
        p1_13 = (p1.get("t", {}).get("13", 0) * 100.0 / p1["v"]) if p1.get("v") else 0.0
        p2_13 = (p2.get("t", {}).get("13", 0) * 100.0 / p2["v"]) if p2.get("v") else 0.0
        p1_22 = (p1.get("t", {}).get("22", 0) * 100.0 / p1["v"]) if p1.get("v") else 0.0
        p2_22 = (p2.get("t", {}).get("22", 0) * 100.0 / p2["v"]) if p2.get("v") else 0.0
        sw_liq = round((p2_13 - p1_13) - (p2_22 - p1_22), 2)

        abst_p1 = round(max(0, loc.aptos - p1.get("c", 0)) * 100.0 / loc.aptos, 1) if loc.aptos else 0.0
        abst_p2 = round(max(0, loc.aptos - p2.get("c", 0)) * 100.0 / loc.aptos, 1) if loc.aptos else 0.0

        features_locais.append(
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [loc.lon, loc.lat]},
                "properties": {
                    "id": lid,
                    "ibge": loc.cod_ibge,
                    "mun": loc.municipio,
                    "z": loc.zona,
                    "nm": loc.nome,
                    "br": loc.bairro,
                    "ap": loc.aptos,
                    "sc": loc.secoes,
                    # Presidente T1
                    "p1_w": p1.get("w", 0),
                    "p1_p": p1.get("p", 0),
                    "p1_m": p1.get("m", 0),
                    "p1_v": p1.get("v", 0),
                    "p1_ab": abst_p1,
                    "p1_bn": p1.get("bn", 0),
                    "p1_13": round(p1_13, 1),
                    "p1_22": round(p1_22, 1),
                    # Presidente T2
                    "p2_w": p2.get("w", 0),
                    "p2_p": p2.get("p", 0),
                    "p2_m": p2.get("m", 0),
                    "p2_v": p2.get("v", 0),
                    "p2_ab": abst_p2,
                    "p2_bn": p2.get("bn", 0),
                    "sw": sw_liq,
                    # Governador T1
                    "g_w": gov.get("w", 0),
                    "g_p": gov.get("p", 0),
                    "g_m": gov.get("m", 0),
                    "g_v": gov.get("v", 0),
                    "g_bn": gov.get("bn", 0),
                    "g_22": round((gov.get("t", {}).get("22", 0) * 100.0 / gov["v"]), 1) if gov.get("v") else 0.0,
                    "g_55": round((gov.get("t", {}).get("55", 0) * 100.0 / gov["v"]), 1) if gov.get("v") else 0.0,
                    # Senador T1
                    "s_w": sen.get("w", 0),
                    "s_p": sen.get("p", 0),
                    "s_m": sen.get("m", 0),
                    "s_v": sen.get("v", 0),
                    "s_bn": sen.get("bn", 0),
                },
            }
        )

    locais_geojson = {"type": "FeatureCollection", "features": features_locais}
    (OUT / "locais_rj.geojson").write_text(
        json.dumps(locais_geojson, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )

    # 3. Drill-down particionado por município
    for cod_ibge, dm in drilldown_municipios.items():
        dm_serial = {
            "cod_ibge": dm["cod_ibge"],
            "nome": dm["nome"],
            "mesorregiao": dm["mesorregiao"],
            "regiao_imediata": dm["regiao_imediata"],
            "populacao_2022": dm["populacao_2022"],
            "pib_per_capita": dm["pib_per_capita"],
            "bairros": sorted(dm["bairros"].values(), key=lambda x: (-x["aptos"], x["bairro"])),
            "locais": sorted(dm["locais"].values(), key=lambda x: (-x["aptos"], x["id"])),
        }
        (OUT_MUN / f"{cod_ibge}.json").write_text(
            json.dumps(dm_serial, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
        )

    # 4. Auditoria validada por Pydantic
    auditoria = AuditoriaPipeline(
        gerado_em=datetime.now().strftime("%d/%m/%Y %H:%M"),
        eleicao="Eleições Gerais 2026 (1º turno: 04/10/2026 · 2º turno: 25/10/2026)",
        uf="RJ",
        total_municipios=len(municipios),
        locais_total_tse=total_locais_tse,
        locais_geocodificados_validos=len(locais_validos),
        locais_rejeitados_geo=len(locais_rejeitados),
        taxa_geocodificacao_pct=round(len(locais_validos) * 100.0 / total_locais_tse, 2),
        reconciliacao=reconciliacao_lista,
        fontes=[
            {
                "nome": "TSE — Votação por Seção Eleitoral 2026 (RJ e BR)",
                "arquivo": "votacao_secao_2026_RJ.zip / votacao_secao_2026_BR.zip",
                "url": "https://dadosabertos.tse.jus.br/",
            },
            {
                "nome": "TSE — Detalhe da Votação por Município e Zona 2026",
                "arquivo": "detalhe_votacao_munzona_2026.zip",
                "url": "https://dadosabertos.tse.jus.br/",
            },
            {
                "nome": "TSE — Eleitorado e Coordenadas por Local de Votação 2026 (RJ)",
                "arquivo": "eleitorado_local_votacao_2026.zip",
                "url": "https://dadosabertos.tse.jus.br/",
            },
            {
                "nome": "TSE — Cadastro de Candidatos 2026 (RJ e BR)",
                "arquivo": "consulta_cand_2026.zip",
                "url": "https://dadosabertos.tse.jus.br/",
            },
            {
                "nome": "IBGE — Malha Municipal UF 33, População (Censo 2022) e PIB (2023)",
                "arquivo": "API v3 Malhas / Agregados 4714 e 5938",
                "url": "https://servicodados.ibge.gov.br/",
            },
        ],
    )
    aud_json = json.dumps(auditoria.model_dump(), ensure_ascii=False, indent=2)
    (OUT / "auditoria.json").write_text(aud_json, encoding="utf-8")
    (PROC / "auditoria.json").write_text(aud_json, encoding="utf-8")

    con.close()
    dt = time.perf_counter() - t0
    print(f"\nCONCLUÍDO em {dt:.1f}s!")
    print("Tamanhos gerados em app/public/dados/:")
    for p in sorted(OUT.glob("*.*")):
        print(f"  {p.name:24s} {p.stat().st_size / 1024:8.1f} KB")
    print(f"  municipios/*.json        {len(list(OUT_MUN.glob('*.json')))} arquivos")
    print("\nReconciliação:")
    for r in reconciliacao_lista:
        print(
            f"  [{r.status}] {r.cargo_nome:18s} T{r.turno} | comp={r.comparecimento_oficial:,} | "
            f"sec={r.total_votos_secoes:,} | dif={r.diferenca_total} | anulados_tec={r.anulados_sub_judice:,}"
        )


if __name__ == "__main__":
    main()
