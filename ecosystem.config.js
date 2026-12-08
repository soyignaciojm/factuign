module.exports = {
  apps: [
    {
      name:        'factuign',
      script:      './apps/instance/dist/main.js',
      cwd:         __dirname,
      instances:   1,
      autorestart: true,
      watch:       false,
      max_memory_restart: '512M',
      env_production: {
        NODE_ENV: 'production',
        PUPPETEER_EXECUTABLE_PATH: '/usr/bin/chromium-browser',
        PUPPETEER_SKIP_CHROMIUM_DOWNLOAD: 'true',
      },
      output:      './logs/factuign-out.log',
      error:       './logs/factuign-err.log',
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
    },
    // «factuign-cp» (apps/control-plane) se quitó el 8-dic-2026: es el servidor de licencias antiguo, sin
    // autenticación. Las licencias las lleva hoy el panel «Licencias» de factuIGN (modules/saas). No volver a arrancarlo.
  ],
};
