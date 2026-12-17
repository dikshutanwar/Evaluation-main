const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const env = require('./config/env');
const routes = require('./routes');
const { UPLOAD_DIR } = require('./middleware/upload');
const { notFound, errorHandler } = require('./middleware/errorHandler');

// Deployment only: when the web app has been built, this one server also serves it (same origin, no CORS setup)
const WEB_DIST = path.join(__dirname, '../../client/dist');
const serveWebApp = (app) => {
	if (!fs.existsSync(WEB_DIST)) return;
	app.use(express.static(WEB_DIST, { index: false }));
	app.use((req, res, next) => {
		if (req.method !== 'GET' || /^\/(api|uploads|socket\.io)(\/|$)/.test(req.path)) return next();
		res.sendFile(path.join(WEB_DIST, 'index.html'));
	});
};

const createApp = () => {
	const app = express();
	serveWebApp(app);
	app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
	app.use(cors({ origin: env.clientOrigins, credentials: true }));
	app.use(express.json({ limit: '100kb' }));
	// Uploaded files: never let a browser guess a type and run it
	app.use('/uploads', express.static(UPLOAD_DIR, { setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff') }));
	app.use('/api', routes);
	app.use(notFound);
	app.use(errorHandler);
	return app;
};

module.exports = createApp;
