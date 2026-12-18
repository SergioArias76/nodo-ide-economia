# Despliegue en el servidor

Servidor objetivo: Ubuntu Server 24.04 LTS, 2 vCPU, 8 GB RAM, 100 GB.

## 1. Preparación del host

```bash
sudo apt update && sudo apt upgrade -y
# Docker oficial
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER

# Elasticsearch lo requiere
echo 'vm.max_map_count=262144' | sudo tee /etc/sysctl.d/99-elasticsearch.conf
sudo sysctl --system

# Firewall: solo SSH y web
sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw enable
```

## 2. Código y configuración

```bash
sudo mkdir -p /opt/nodo-ide && sudo chown $USER /opt/nodo-ide
git clone <url-del-repo> /opt/nodo-ide
cd /opt/nodo-ide
cp .env.example .env && chmod 600 .env   # completar contraseñas y DOMINIO
```

## 3. Certificado TLS

Colocar en `nginx/certs/`:

- `fullchain.pem`
- `privkey.pem`

Origen a definir con la DGOI (wildcard provincial o Let's Encrypt con certbot).

## 4. Ruteo por calles

El análisis del visor (distancias y tiempos por calles, y el camino de cada resultado) usa un ruteo propio
(OSRM), no un servidor público. Antes del primer arranque, y cada mes o dos para tener las calles nuevas:

```bash
mkdir -p datos/osm
curl -fL -o datos/osm/argentina-$(date +%y%m%d).osm.pbf https://download.geofabrik.de/south-america/argentina-latest.osm.pbf
bash scripts/preparar-ruteo.sh
docker compose up -d --force-recreate osrm-car osrm-bike osrm-foot   # si ya estaba andando
```

Necesita unos 6 GB de memoria libre y 10 GB de disco mientras arma los grafos (unos minutos por modo).
Si falla, quedan los grafos anteriores.

## 5. Arranque

```bash
docker compose pull
docker compose up -d
docker compose logs -f
```

## 6. Post-instalación

- [ ] Cambiar contraseña de `admin` en GeoNetwork (por defecto `admin/admin`; lo hace `scripts/configurar-geonetwork.sh`).
- [ ] Limitar la administración a la red del área: en `nginx/snippets/redes-admin.conf` dejar solo esa red
  (y `127.0.0.0/8` para los scripts que corren en el servidor) y reiniciar nginx. Desde las demás redes,
  la interfaz y el REST de GeoServer, el ingreso y la consola de GeoNetwork y `/ubicaciones` responden 403,
  y GeoServer y GeoNetwork no reciben usuario y contraseña. Lo que entra por el túnel de Cloudflare
  queda siempre afuera.
- [ ] Verificar login de GeoServer con las credenciales del `.env`.
- [ ] En GeoServer: crear workspace `economia` y store PostGIS (ver [geoserver/README.md](../geoserver/README.md)).
- [ ] Programar backup diario: `scripts/backup.sh` en cron.
- [ ] Copiar al nodo las capas nacionales recortadas al Chubut: `node scripts/importar-capas-nacionales.mjs` (requiere Node 20 o más y `npm ci` en `portal/`, de donde toma Turf). El visor las usa en lugar de los servicios originales, que pueden tardar o no responder. Programarlo semanal en cron, por ejemplo los domingos a las 4:

  ```cron
  0 4 * * 0  cd /opt/nodo-ide-economia && node scripts/importar-capas-nacionales.mjs >> /var/log/capas-nacionales.log 2>&1
  ```

  Si una capa falla, queda la copia anterior y el visor la sigue usando; si nunca se copió, el visor la pide al servicio original. Se puede reintentar una sola: `node scripts/importar-capas-nacionales.mjs edificio-de-salud`.
- [ ] Cargar las fichas de metadatos de todas las capas en GeoNetwork: `node scripts/cargar-metadatos-geonetwork.mjs`. Conviene correrlo después de cada copia de capas nacionales, para que las fichas tengan la fecha de la última copia:

  ```cron
  30 4 * * 0  cd /opt/nodo-ide-economia && node scripts/cargar-metadatos-geonetwork.mjs >> /var/log/metadatos.log 2>&1
  ```

## Actualizaciones

1. Pedir snapshot a la DGOI.
2. Ejecutar `scripts/backup.sh`.
3. Cambiar versión en `.env`, `docker compose pull && docker compose up -d`.
4. Verificar servicios (GetCapabilities WMS/WFS, catálogo).
