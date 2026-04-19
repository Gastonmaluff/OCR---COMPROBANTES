# OCR Comprobantes Multienvios (Primera version)

Aplicacion web local (sin backend) para:

- Cargar imágenes de comprobantes en lote
- Ejecutar OCR en el navegador con `Tesseract.js`
- Extraer campos clave (`DESTINATARIO`, `TELEFONO`, `GUIA`, `FECHA GUIA`, `DESCRIPCION`, `TOTAL`)
- Revisar y editar resultados en tabla
- Exportar a `CSV` y `XLSX`

## Como ejecutar

1. Abri una terminal en esta carpeta.
2. Levanta un servidor local simple:

```powershell
py -m http.server 5500
```

3. Abri en el navegador:

```text
http://localhost:5500
```

Nota: es mejor usar `http://localhost` en lugar de abrir `index.html` directo, para evitar problemas de carga del worker de OCR.

## Flujo de uso

1. Arrastra o selecciona multiples imagenes.
2. En miniaturas:
   - Podes eliminar imagenes.
   - Podes ajustar rotacion por imagen (0, 90, 180, 270 grados).
3. Ajusta contraste si hace falta.
4. Presiona **Procesar lote**.
5. Revisa/edita la tabla.
6. Exporta a CSV/XLSX o copia destinatarios.

## Firebase

Se agrego configuracion base:

- `firebase-config.js`: config web para futuras integraciones Firebase
- `firebase.json` y `.firebaserc`: listos para Firebase Hosting

Deploy sugerido:

```powershell
npm install -D firebase-tools
npx firebase-tools login
npx firebase-tools deploy --only hosting
```

## Archivos principales

- `index.html`: estructura principal
- `styles.css`: diseno visual
- `app.js`: logica OCR, parseo, tabla editable, exportaciones y utilidades
