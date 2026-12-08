"""Contratos de validação Pydantic v2 para os dados do Atlas Eleitoral RJ 2026."""

from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field, field_validator


LAT_MIN_RJ = -23.50
LAT_MAX_RJ = -20.60
LON_MIN_RJ = -45.05
LON_MAX_RJ = -40.80


class MunicipioMeta(BaseModel):
    cod_ibge: str = Field(pattern=r"^33\d{5}$")
    cod_tse: int = Field(gt=0)
    nome: str = Field(min_length=2)
    mesorregiao: str = Field(min_length=2)
    regiao_imediata: str = Field(min_length=2)
    populacao_2022: int = Field(gt=0)
    pib_mil_2023: float = Field(gt=0)
    pib_per_capita: float = Field(gt=0)
    lon: float = Field(ge=LON_MIN_RJ, le=LON_MAX_RJ)
    lat: float = Field(ge=LAT_MIN_RJ, le=LAT_MAX_RJ)


class CandidatoMeta(BaseModel):
    numero: int = Field(gt=0)
    nome: str = Field(min_length=1)
    partido: str = Field(min_length=1)
    situacao: str
    anulado: bool = False
    cor: str = Field(pattern=r"^#[0-9A-Fa-f]{6}$")
    votos_estado_t1: int = Field(ge=0)
    pct_estado_t1: float = Field(ge=0.0, le=100.0)
    votos_estado_t2: int | None = Field(default=None, ge=0)
    pct_estado_t2: float | None = Field(default=None, ge=0.0, le=100.0)


class LocalVotacao(BaseModel):
    id: str = Field(min_length=3)
    cod_ibge: str = Field(pattern=r"^33\d{5}$")
    cod_tse: int = Field(gt=0)
    municipio: str
    zona: int = Field(gt=0)
    nr_local: int = Field(gt=0)
    nome: str = Field(min_length=1)
    bairro: str
    endereco: str
    lat: float = Field(ge=LAT_MIN_RJ, le=LAT_MAX_RJ)
    lon: float = Field(ge=LON_MIN_RJ, le=LON_MAX_RJ)
    aptos: int = Field(ge=0)
    secoes: int = Field(gt=0)

    @field_validator("bairro", "endereco", mode="before")
    @classmethod
    def limpar_texto(cls, v: object) -> str:
        if v is None:
            return "Não informado"
        s = str(v).strip()
        return s if s and s not in ("#NULO", "#NE", "-1") else "Não informado"


class ReconciliacaoCargo(BaseModel):
    cargo_id: Literal["presidente", "governador", "senador", "dep_federal", "dep_estadual"]
    cargo_nome: str
    turno: Literal[1, 2]
    municipios_count: int = Field(ge=92, le=92)
    aptos_oficial: int = Field(gt=0)
    comparecimento_oficial: int = Field(gt=0)
    abstencao_oficial: int = Field(ge=0)
    brancos_oficial: int = Field(ge=0)
    nulos_oficial: int = Field(ge=0)
    validos_nominais_oficial: int = Field(ge=0)
    legenda_oficial: int = Field(ge=0)
    anulados_sub_judice: int = Field(ge=0)
    total_votos_secoes: int = Field(gt=0)
    diferenca_total: int
    nota: str
    status: Literal["OK", "ALERTA"]


class AuditoriaPipeline(BaseModel):
    gerado_em: str
    eleicao: str
    uf: Literal["RJ"]
    total_municipios: int = Field(ge=92, le=92)
    locais_total_tse: int = Field(gt=0)
    locais_geocodificados_validos: int = Field(gt=0)
    locais_rejeitados_geo: int = Field(ge=0)
    taxa_geocodificacao_pct: float = Field(ge=0.0, le=100.0)
    reconciliacao: list[ReconciliacaoCargo]
    fontes: list[dict[str, str]]
