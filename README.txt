KiratiYH - Chat image upload repair

Files:
- app.js: updated from the latest consolidated build. Fixes chat image upload handling for mobile browsers that provide an empty or generic MIME type, adds HEIC/HEIF file picker support, validates image extensions and size, reports Cloudinary errors, and waits for the server acknowledgement before clearing the composer.
- server.js: retained from the same latest consolidated build; no server-side behavior was changed in this repair.

Install:
Replace app.js and server.js in the project with these files, then redeploy/restart the Render service.

Note: JavaScript syntax was checked locally. A live Cloudinary upload test was not possible in this environment.
