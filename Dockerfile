FROM python:3.12-slim

# Instala dependências do sistema necessárias para o psycopg2 e compilação
RUN apt-get update && apt-get install -y \
    gcc \
    libpq-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copia e instala as dependências do Python
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copia o código do backend e do frontend
COPY . .

EXPOSE 5000

CMD ["python", "backend/app.py"]