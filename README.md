# OCR Comprobantes Multienvios

Aplicacion web local (sin backend) para procesar fotos reales de comprobantes:

- Carga multiple por lote (drag and drop + selector)
- Deteccion de documento con OpenCV.js
- Correccion de perspectiva (tipo escaneo)
- Fallback manual de recorte con 4 puntos
- Preprocesado OCR: grises, contraste, threshold adaptativo, reduccion de ruido y sharpen suave
- OCR por zonas con Tesseract.js
- Parser tolerante a errores OCR para campos clave
- Tabla editable con estado y motivo de revision
- Exportacion a CSV y XLSX

## Campos extraidos

- DESTINATARIO
- TELEFONO
- GUIA
- FECHA GUIA
- DESCRIPCION
- TOTAL

## Reglas de revision

La fila queda en `Revisar` si ocurre alguna de estas condiciones:

- destinatario incompleto
- telefono dudoso
- guia no detectada
- OCR debil

Importante: no se permite estado `OK` si el destinatario no cumple validacion minima.

## Como ejecutar

1. Abri una terminal en esta carpeta.
2. Levanta servidor local:

```powershell
py -m http.server 5500
```

3. Abri en navegador:

```text
http://localhost:5500
```

## Librerias usadas

- OpenCV.js (deteccion/recorte/perspectiva/preprocesado)
- Tesseract.js (OCR)
- SheetJS (XLSX)

## Firebase (base)

Queda incluida configuracion base para evoluciones futuras:

- `firebase-config.js`
- `firebase.json`
- `.firebaserc`

Deploy sugerido:

```powershell
npx firebase-tools deploy --only hosting
```
