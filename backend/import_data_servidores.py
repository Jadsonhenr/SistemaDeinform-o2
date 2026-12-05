import os
import pathlib
import re

import pandas as pd
import psycopg2
from psycopg2.extras import execute_batch
from dotenv import load_dotenv


BASE_DIR = pathlib.Path(__file__).resolve().parent.parent

load_dotenv(BASE_DIR / ".env")
load_dotenv(BASE_DIR / ".env.local")

DATABASE_URL = os.getenv("DATABASE_URL")


def clean_data(filepath):
    """Lê e prepara os dados dos servidores."""

    try:
        df = pd.read_csv(
            filepath,
            header=None,
            encoding="utf-8",
            sep=";",
            dtype=str,
            keep_default_na=False
        )
    except (UnicodeDecodeError, pd.errors.ParserError):
        df = pd.read_csv(
            filepath,
            header=None,
            encoding="iso-8859-1",
            sep=";",
            dtype=str,
            keep_default_na=False
        )

    df = df.iloc[:, :8].copy()

    df.columns = [
        "nome",
        "cpf",
        "codigo_da_carreira",
        "descricao_do_cargo_emprego",
        "uf_da_upag_de_vinculacao",
        "denominacao_do_orgao_de_atuacao",
        "mes_de_referencia",
        "valor_da_remuneracao"
    ]

    # Remove cabeçalhos que aparecem no meio do arquivo.
    df = df[
        ~df["uf_da_upag_de_vinculacao"].str.contains(
            "UPAG", case=False, na=False
        )
    ].copy()

    df = df[
        ~df["mes_de_referencia"].str.contains(
            "referência|referencia", case=False, na=False
        )
    ].copy()

    # Limpa os campos de texto.
    colunas_texto = [
        "nome",
        "cpf",
        "codigo_da_carreira",
        "descricao_do_cargo_emprego",
        "uf_da_upag_de_vinculacao",
        "denominacao_do_orgao_de_atuacao",
        "mes_de_referencia"
    ]

    for coluna in colunas_texto:
        df[coluna] = df[coluna].astype(str).str.strip()

    # Valida UF.
    def validar_uf(valor):
        valor = str(valor).strip().upper()

        if re.fullmatch(r"[A-Z]{2}", valor):
            return valor

        return None

    df["uf_da_upag_de_vinculacao"] = (
        df["uf_da_upag_de_vinculacao"].apply(validar_uf)
    )

    # Converte remuneração.
    df["valor_da_remuneracao"] = (
        df["valor_da_remuneracao"]
        .astype(str)
        .str.replace(".", "", regex=False)
        .str.replace(",", ".", regex=False)
    )

    df["valor_da_remuneracao"] = pd.to_numeric(
        df["valor_da_remuneracao"],
        errors="coerce"
    ).fillna(0.0)

    # Limita os campos conforme o banco.
    limites = {
        "nome": 255,
        "cpf": 20,
        "codigo_da_carreira": 50,
        "descricao_do_cargo_emprego": 255,
        "denominacao_do_orgao_de_atuacao": 255,
        "mes_de_referencia": 10
    }

    for coluna, limite in limites.items():
        df[coluna] = df[coluna].fillna("").astype(str).str[:limite]

    print(f"Registros preparados: {len(df)}")

    return df


def get_connection():
    """Conecta ao banco PostgreSQL do Neon."""

    if not DATABASE_URL:
        raise RuntimeError(
            "DATABASE_URL não encontrada. Verifique o .env.local."
        )

    return psycopg2.connect(
        DATABASE_URL,
        connect_timeout=30
    )


def normalizar_texto(valor, limite):
    """Converte valores vazios ou nan em texto vazio."""

    if pd.isna(valor):
        return ""

    texto = str(valor).strip()

    if texto.lower() in ("nan", "none", "null"):
        return ""

    return texto[:limite]


def normalizar_uf(valor):
    """Converte UF inválida ou vazia em NULL."""

    if pd.isna(valor):
        return None

    uf = str(valor).strip().upper()

    if re.fullmatch(r"[A-Z]{2}", uf):
        return uf

    return None


def run_import(csv_filepath):
    """Importa os registros para a tabela servidores."""

    if not pathlib.Path(csv_filepath).exists():
        raise FileNotFoundError(
            f"Arquivo não encontrado: {csv_filepath}"
        )

    print(f"Lendo arquivo: {csv_filepath}")

    df = clean_data(csv_filepath)

    data_tuples = []

    for row in df.to_dict("records"):

        data_tuples.append((
            normalizar_texto(row["nome"], 255),
            normalizar_texto(row["cpf"], 20),
            normalizar_texto(row["codigo_da_carreira"], 50),
            normalizar_texto(row["descricao_do_cargo_emprego"], 255),
            normalizar_uf(row["uf_da_upag_de_vinculacao"]),
            normalizar_texto(
                row["denominacao_do_orgao_de_atuacao"], 255
            ),
            normalizar_texto(row["mes_de_referencia"], 10),
            float(row["valor_da_remuneracao"])
        ))

    print(f"Total de registros para importar: {len(data_tuples)}")

    conn = get_connection()

    try:
        with conn.cursor() as cursor:

            insert_query = """
                INSERT INTO servidores (
                    nome,
                    cpf,
                    codigo_da_carreira,
                    descricao_do_cargo_emprego,
                    uf_da_upag_de_vinculacao,
                    denominacao_do_orgao_de_atuacao,
                    mes_de_referencia,
                    valor_da_remuneracao
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s);
            """

            print("Iniciando importação para o Neon...")

            execute_batch(
                cursor,
                insert_query,
                data_tuples,
                page_size=1000
            )

        conn.commit()

        print("Importação concluída com sucesso!")

    except Exception:
        conn.rollback()
        print("Erro na importação. Transação cancelada.")
        raise

    finally:
        conn.close()


if __name__ == "__main__":
    csv_path = BASE_DIR / "data" / "CARREIRA_112025.csv"
    run_import(csv_path)
