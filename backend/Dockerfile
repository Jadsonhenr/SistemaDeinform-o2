FROM python:3.12-slim

# Instala dependências de sistema para o psycopg2
RUN apt-get update && apt-get install -y \
    gcc \
    libpq-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copia e instala as dependências do Python a partir da raiz
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copia todo o código do repositório (backend e frontend) para dentro do container
COPY . .

EXPOSE 5000

CMD ["python", "backend/app.py"]