# Deploy de demonstração na AWS (EC2)

Este guia coloca o sistema no ar numa máquina virtual da AWS para **demonstração e estudo**. Não é
um deploy de produção: não há backup do banco, alta disponibilidade, domínio próprio nem
monitoramento. As limitações estão no fim do guia.

O caminho escolhido prioriza segurança com pouco esforço:

- acesso administrativo pelo **Session Manager**, sem porta SSH aberta;
- só as portas 80 e 443 abertas para a internet;
- senhas e segredos gerados no próprio servidor, fora do repositório;
- `NODE_ENV=production`, em que a API se recusa a subir com os segredos de desenvolvimento;
- HTTPS obrigatório, porque os cookies de sessão são `Secure`: sem HTTPS o login não se mantém.

Os nomes de tela abaixo são os do console em inglês. Se o seu estiver em português, troque o
idioma no rodapé do console ou procure o equivalente (por exemplo, _Roles_ é _Funções_).

## Custos

Contas criadas a partir de 15/07/2025 começam no **Free plan**: créditos para gastar em até 6
meses, sem cobrança no cartão enquanto a conta não for mudada para o plano pago. Confira o plano
em **Billing and Cost Management** antes de começar. Fazer o upgrade ou entrar no AWS
Organizations passa a conta para o plano pago.

O que consome créditos neste guia: a instância e o IP público enquanto ela existe, e o disco
(EBS) enquanto ele existe, mesmo com a instância parada. O passo [Apagar tudo](#apagar-tudo)
remove o que gera custo.

Recomendado antes de tudo: **MFA** no usuário raiz (_Security credentials → Assign MFA device_)
e um orçamento **Zero spend budget** (_Billing → Budgets → Create budget_), que avisa por e-mail
se algo gerar custo.

## 1. Role do Session Manager

A role permite que a instância fale com o Session Manager, que abre um terminal do servidor no
navegador sem SSH.

1. **IAM → Roles → Create role**.
2. _Trusted entity type_: **AWS service**; _Use case_: **EC2** → **Next**.
3. Marque a política **`AmazonSSMManagedInstanceCore`** → **Next**.
4. _Role name_: `scheduling-lab-ssm` → **Create role**.

## 2. Instância

**EC2 → Launch instance**:

| Campo                                    | Valor                                                               |
| ---------------------------------------- | ------------------------------------------------------------------- |
| Name                                     | `scheduling-lab`                                                    |
| AMI                                      | Amazon Linux 2023, 64-bit (x86)                                     |
| Instance type                            | **t3.small** (2 GB de RAM; confira a etiqueta _Free tier eligible_) |
| Key pair                                 | **Proceed without a key pair**                                      |
| Network settings → Auto-assign public IP | **Enable**                                                          |
| Firewall                                 | **Create security group**                                           |
| Regras                                   | **desmarque SSH**; marque **HTTP** e **HTTPS** da internet          |
| Storage                                  | 20 GiB, gp3                                                         |
| Advanced details → IAM instance profile  | `scheduling-lab-ssm`                                                |

A t3.micro (1 GB) não basta para montar as imagens no próprio servidor.

Depois de **Launch instance**, espere o estado _Running_ e entre por **Connect → Session
Manager → Connect**. Se o botão estiver desativado, espere alguns minutos: o agente demora a se
registrar. A aba _EC2 Instance Connect_ usa SSH e não funciona sem a porta 22, de propósito.

## 3. Preparar o servidor

No terminal do Session Manager, vire root e crie 2 GB de swap, para o build não ser morto por
falta de memória:

```bash
sudo -i
dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
free -h
```

Instale Docker e Git:

```bash
dnf install -y -q docker git
systemctl enable --now docker
```

O Docker do Amazon Linux não traz o Compose e traz um Buildx antigo. Instale os dois do GitHub
oficial da Docker, conferindo o checksum (troque as versões pelas mais recentes de
[docker/compose](https://github.com/docker/compose/releases) e
[docker/buildx](https://github.com/docker/buildx/releases)). O `rm -f` evita a pergunta de
confirmação que o `rm` do root faz no Amazon Linux, que consumiria a linha seguinte colada.

```bash
COMPOSE=v5.8.1
BUILDX=v0.39.1
mkdir -p /usr/local/lib/docker/cli-plugins && cd /usr/local/lib/docker/cli-plugins
curl -fsSLO https://github.com/docker/compose/releases/download/$COMPOSE/docker-compose-linux-x86_64
curl -fsSLO https://github.com/docker/compose/releases/download/$COMPOSE/docker-compose-linux-x86_64.sha256
sha256sum -c docker-compose-linux-x86_64.sha256 && mv -f docker-compose-linux-x86_64 docker-compose
rm -f docker-compose-linux-x86_64.sha256
curl -fsSLO https://github.com/docker/buildx/releases/download/$BUILDX/buildx-$BUILDX.linux-amd64
curl -fsSL https://github.com/docker/buildx/releases/download/$BUILDX/checksums.txt \
  | grep " \*\?buildx-$BUILDX.linux-amd64$" | sha256sum -c \
  && mv -f buildx-$BUILDX.linux-amd64 docker-buildx
chmod +x docker-compose docker-buildx
cd ~ && docker compose version && docker buildx version
```

Se algum `sha256sum -c` não disser `OK`, pare: o arquivo baixado não é o publicado.

## 4. Projeto e `.env`

O bloco abaixo clona o projeto e gera o `.env` com segredos aleatórios. O IP público vem do
serviço de metadados da instância (IMDSv2), que só responde de dentro dela.

```bash
git clone -q https://github.com/EricTeixeir/scheduling-system.git /opt/scheduling-system
cd /opt/scheduling-system
TOKEN=$(curl -fsS -X PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 60")
PUBLIC_IP=$(curl -fsS -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/public-ipv4)
DB_PASS=$(openssl rand -hex 24)
umask 077
cat > .env <<EOF
POSTGRES_USER=scheduling
POSTGRES_PASSWORD=$DB_PASS
POSTGRES_DB=scheduling
DATABASE_URL=postgresql://scheduling:$DB_PASS@db:5432/scheduling
WEB_PORT=127.0.0.1:8080
NODE_ENV=production
JWT_SECRET=$(openssl rand -base64 48 | tr '+/' '-_' | tr -d '=\n')
CORS_ORIGINS=https://$PUBLIC_IP
SEED_ADMIN_EMAIL=admin@example.com
SEED_ADMIN_PASSWORD=$(openssl rand -hex 10)
SEED_CLIENT_EMAIL=cliente@example.com
SEED_CLIENT_PASSWORD=$(openssl rand -hex 10)
EOF
unset DB_PASS TOKEN
cut -d= -f1 .env
```

- `WEB_PORT=127.0.0.1:8080`: o site só responde dentro do servidor; quem atende a internet é o
  Caddy (passo 6).
- `CORS_ORIGINS` precisa ser explícito: o valor padrão do compose, `http://localhost:${WEB_PORT}`,
  vira uma origem inválida quando `WEB_PORT` inclui o IP, e a API se recusa a subir.
- `umask 077` deixa o `.env` legível só pelo root.

## 5. Subir a stack

```bash
cd /opt/scheduling-system
docker compose up -d --build
docker compose ps -a
```

O build leva uns 10 minutos na t3.small. O esperado: `db`, `api` e `web` _healthy_ e `migrate`
_Exited (0)_. Se o `migrate` sair com erro, veja `docker compose logs migrate`.

## 6. HTTPS com o Caddy

O [Caddy](https://caddyserver.com/) atende as portas 80 e 443 e repassa para o site em
`127.0.0.1:8080`. Sem domínio, ele assina o próprio certificado (`tls internal`): a conexão é
cifrada, mas o navegador mostra um aviso, porque a autoridade não é reconhecida. Acessando por
IP, o navegador não envia o nome do site (SNI), e o `default_sni` diz ao Caddy qual certificado
usar.

```bash
PUBLIC_IP=$(grep '^CORS_ORIGINS=' /opt/scheduling-system/.env | sed 's#.*https://##')
mkdir -p /opt/caddy && cat > /opt/caddy/Caddyfile <<EOF
{
	default_sni $PUBLIC_IP
}
https://$PUBLIC_IP {
	tls internal
	reverse_proxy 127.0.0.1:8080
}
EOF
docker run -d --name caddy --restart unless-stopped --network host \
  -v /opt/caddy/Caddyfile:/etc/caddy/Caddyfile:ro -v caddy_data:/data \
  caddy:2.11.9-alpine
curl -sk -o /dev/null -w "HTTPS: %{http_code}\n" https://$PUBLIC_IP/
```

Com um domínio apontando para o IP, troque o endereço do site pelo domínio e apague a linha
`tls internal`: o Caddy obtém um certificado do Let's Encrypt sozinho e o aviso some.

## 7. Acessar

Abra `https://<IP público>`, aceite o aviso do certificado e entre com uma das contas do seed.
As senhas foram geradas no passo 4 e ficam só no servidor:

```bash
grep '^SEED_' /opt/scheduling-system/.env
```

## Religar a instância

Parar a instância (_Instance state → Stop instance_) libera o IP público; ao iniciar de novo, o IP
muda e o site para de responder até o `.env` e o Caddyfile receberem o IP novo:

```bash
sudo -i
cd /opt/scheduling-system
TOKEN=$(curl -fsS -X PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 60")
NEW_IP=$(curl -fsS -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/public-ipv4)
OLD_IP=$(grep '^CORS_ORIGINS=' .env | sed 's#.*https://##')
sed -i "s#$OLD_IP#$NEW_IP#g" .env /opt/caddy/Caddyfile
docker compose up -d && docker restart caddy
echo "https://$NEW_IP"
```

Instância parada não cobra uso, mas o disco continua consumindo créditos.

## Apagar tudo

1. **EC2 → Instances** → `scheduling-lab` → **Instance state → Terminate (delete) instance**.
2. **EC2 → Elastic Block Store → Volumes**: a lista deve ficar vazia (o disco é apagado com a
   instância). Exclua qualquer volume que sobrar como _Available_.

Só esses dois geram custo. O security group e a role `scheduling-lab-ssm` são gratuitos e podem
ser apagados ou reaproveitados.

## Limitações

- **Certificado autoassinado**: o navegador mostra aviso. Para um certificado reconhecido, é
  preciso um domínio (veja o passo 6).
- **Rate limit por IP**: com o Caddy na frente, o nginx do projeto vê todas as requisições vindo
  do mesmo endereço interno, e o limite passa a valer para todos os visitantes juntos. Num deploy
  real, o nginx precisaria confiar no `X-Forwarded-For` enviado pelo proxy.
- **Build no servidor**: as imagens são montadas na própria instância, o que exige swap e
  demora. Num deploy real, o CI publicaria as imagens num registro e o servidor só as baixaria.
- **Sem backup nem alta disponibilidade**: o banco vive num volume Docker da instância e some com
  ela.
