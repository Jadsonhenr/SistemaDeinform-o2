import os
import csv
import pathlib
from datetime import datetime
from decimal import Decimal, InvalidOperation

import psycopg2
from psycopg2.extras import execute_batch
from dotenv import load_dotenv


BASE_DIR = pathlib.Path(__file__).resolve().parent.parent
ARQUIVO_CSV = BASE_DIR / "data" / "APOSENTADOS_052026_FULL.csv"

TOTAL_ESPERADO = 412354
TAMANHO_LOTE = 1000


# Carrega as configurações do banco.
load_dotenv(BASE_DIR / ".env")
load_dotenv(BASE_DIR / ".env.local", override=True)

DATABASE_URL = (
    os.getenv("DATABASE_URL_UNPOOLED")
    or os.getenv("DATABASE_URL")
)

if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL não foi configurada.")


def limpar(valor):
    """Remove espaços e normaliza valores vazios."""
    if valor is None:
        return None

    valor = valor.strip()

    if valor.lower() in ("", "nan", "none", "null"):
        return None

    return valor


def corrigir_linha(campos):
    """Corrige registros com ponto e vírgula excedente na portaria."""

    if len(campos) == 19:
        campos = (
            campos[:13]
            + [";".join(campos[13:15])]
            + campos[15:]
        )

    elif len(campos) == 20:
        campos = (
            campos[:13]
            + [";".join(campos[13:16])]
            + campos[16:]
        )

    if len(campos) != 18:
        raise ValueError(
            f"Registro possui {len(campos)} campos, esperado: 18."
        )

    return campos


def converter_data(valor):
    """Converte datas do arquivo para o formato DATE do PostgreSQL."""

    valor = limpar(valor)

    if not valor:
        return None

    formatos = (
        "%d%m%Y",
        "%d/%m/%Y",
        "%Y-%m-%d",
        "%Y%m%d",
    )

    for formato in formatos:
        try:
            return datetime.strptime(valor, formato).date()
        except ValueError:
            continue

    raise ValueError(f"Data inválida: {valor!r}")


def converter_valor(valor):
    """Converte valores monetários brasileiros para Decimal."""

    valor = limpar(valor)

    if not valor:
        return None

    valor = valor.replace("R$", "").replace(" ", "")
    valor = valor.replace(".", "").replace(",", ".")

    try:
        return Decimal(valor)
    except InvalidOperation:
        raise ValueError(f"Valor monetário inválido: {valor!r}")


def preparar_registro(campos):
    """Mapeia as 18 colunas do CSV para a tabela PostgreSQL."""

    return (
        limpar(campos[0]),                  # nome
        limpar(campos[1]),                  # cpf
        limpar(campos[2]),                  # matricula_do_servidor
        limpar(campos[3]),                  # nome_do_orgao
        limpar(campos[4]),                  # sigla_do_orgao
        limpar(campos[5]),                  # codigo_do_orgao_superior
        limpar(campos[6]),                  # cargo
        limpar(campos[7]),                  # classe
        limpar(campos[8]),                  # padrao
        limpar(campos[9]),                  # referencia
        limpar(campos[10]),                 # nivel
        limpar(campos[11]),                 # tipo_de_aposentadoria
        limpar(campos[12]),                 # fundamentacao_da_inatividade
        limpar(campos[13]),                 # nome_diploma_legal
        converter_data(campos[14]),         # data_publicacao_do_diploma_legal
        limpar(campos[15]),                 # ocorrencia_de_ingresso_no_servico_publico
        converter_data(campos[16]),         # data_de_ocorrencia_de_ingresso_no_servico_publico
        converter_valor(campos[17]),       # valor_do_rendimento_liquido
        None,                               # uf: não existe no CSV
    )


SQL_INSERT = """
    INSERT INTO servidores_aposentados (
        nome,
        cpf,
        matricula_do_servidor,
        nome_do_orgao,
        sigla_do_orgao,
        codigo_do_orgao_superior,
        cargo,
        classe,
        padrao,
        referencia,
        nivel,
        tipo_de_aposentadoria,
        fundamentacao_da_inatividade,
        nome_diploma_legal,
        data_publicacao_do_diploma_legal,
        ocorrencia_de_ingresso_no_servico_publico,
        data_de_ocorrencia_de_ingresso_no_servico_publico,
        valor_do_rendimento_liquido,
        uf
    )
    VALUES (
        %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
        %s, %s, %s, %s, %s, %s, %s, %s, %s
    )
"""


def importar():
    if not ARQUIVO_CSV.exists():
        raise FileNotFoundError(
            f"Arquivo não encontrado: {ARQUIVO_CSV}"
        )

    print("Conectando ao PostgreSQL...")

    conexao = psycopg2.connect(
        DATABASE_URL,
        connect_timeout=15
    )

    try:
        with conexao.cursor() as cursor:

            cursor.execute(
                "SELECT COUNT(*) FROM servidores_aposentados"
            )

            existentes = cursor.fetchone()[0]

            if existentes != 0:
                raise RuntimeError(
                    f"A tabela já possui {existentes} registros. "
                    "Importação cancelada para evitar duplicações."
                )

            print("Tabela servidores_aposentados está vazia.")
            print("Iniciando leitura do arquivo...")

            lote = []
            total = 0
            registros_19 = 0
            registros_20 = 0

            with open(
                ARQUIVO_CSV,
                "r",
                encoding="latin1",
                newline=""
            ) as arquivo:

                # Cabeçalho original do CSV.
                next(arquivo)

                for numero_linha, linha in enumerate(
                    arquivo,
                    start=2
                ):

                    campos = linha.rstrip("\r\n").split(";")

                    if len(campos) == 19:
                        registros_19 += 1

                    elif len(campos) == 20:
                        registros_20 += 1

                    try:
                        campos = corrigir_linha(campos)
                        registro = preparar_registro(campos)

                        if not registro[0]:
                            raise ValueError("Nome vazio.")

                        if len(registro[13] or "") > 255:
                            raise ValueError(
                                "Portaria excede 255 caracteres."
                            )

                        if len(registro[15] or "") > 255:
                            raise ValueError(
                                "Ocorrência excede 255 caracteres."
                            )

                    except Exception as erro:
                        raise RuntimeError(
                            f"Erro na linha física {numero_linha}: {erro}"
                        ) from erro

                    lote.append(registro)
                    total += 1

                    if len(lote) >= TAMANHO_LOTE:
                        execute_batch(
                            cursor,
                            SQL_INSERT,
                            lote,
                            page_size=500
                        )

                        lote.clear()

                    if total % 10000 == 0:
                        print(
                            f"Registros preparados: {total:,}".replace(",", ".")
                        )

                if lote:
                    execute_batch(
                        cursor,
                        SQL_INSERT,
                        lote,
                        page_size=500
                    )

            print("\nLeitura concluída.")
            print(f"Total lido: {total}")
            print(f"Registros com 19 campos: {registros_19}")
            print(f"Registros com 20 campos: {registros_20}")

            if total != TOTAL_ESPERADO:
                raise RuntimeError(
                    f"Quantidade inesperada: {total}. "
                    f"Esperado: {TOTAL_ESPERADO}. "
                    "Transação será cancelada."
                )

            cursor.execute(
                "SELECT COUNT(*) FROM servidores_aposentados"
            )

            inseridos = cursor.fetchone()[0]

            if inseridos != TOTAL_ESPERADO:
                raise RuntimeError(
                    f"Contagem no banco incorreta: {inseridos}"
                )

        conexao.commit()

        print("\n===================================")
        print("IMPORTAÇÃO CONCLUÍDA COM SUCESSO!")
        print(f"Total inserido: {inseridos}")
        print("===================================")

    except Exception:
        conexao.rollback()
        print("\nERRO: transação cancelada.")
        print("Nenhum registro desta importação foi confirmado.")
        raise

    finally:
        conexao.close()


if __name__ == "__main__":
    importar()
