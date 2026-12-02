// This file is part of Pa11y Webservice.
//
// Pa11y Webservice is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// Pa11y Webservice is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with Pa11y Webservice.  If not, see <http://www.gnu.org/licenses/>.
'use strict';

const fs = require('fs');
const jsonPath = `./config/${process.env.NODE_ENV || 'development'}.json`;

if (fs.existsSync(jsonPath)) {
	const jsonConfig = require(jsonPath);

	module.exports = {
		database: env('DATABASE', jsonConfig.database),
		host: env('HOST', jsonConfig.host),
		port: Number(env('PORT', jsonConfig.port)),
		cron: env('CRON', jsonConfig.cron),
		chromeLaunchConfig: jsonConfig.chromeLaunchConfig || {},
		numWorkers: jsonConfig.numWorkers || 2,
		defaultRunners: parseRunners(env('RUNNERS', jsonConfig.defaultRunners))
	};
} else {
	module.exports = {
		database: env('DATABASE', 'mongodb://localhost/pa11y-webservice'),
		host: env('HOST', '0.0.0.0'),
		port: Number(env('PORT', '3000')),
		cron: env('CRON', false),
		chromeLaunchConfig: {},
		numWorkers: Number(env('NUM_WORKERS', '2')),
		defaultRunners: parseRunners(env('RUNNERS', false))
	};
}

function env(name, defaultValue) {
	const value = process.env[name];
	return (typeof value === 'string' ? value : defaultValue);
}

// Normalises the runner configuration into an array of runner names.
// Accepts a comma-separated string (from the RUNNERS environment variable),
// an array (from a JSON config file), or a falsy value. Unknown names are
// dropped rather than passed on, because Pa11y throws when it cannot load a
// runner and that would fail every scheduled task.
function parseRunners(value) {
	// Declared inside the function: this file calls parseRunners during module
	// initialisation, before a file-scoped const would be initialised.
	const validRunners = ['axe', 'ibm'];
	let runners = value;
	if (typeof runners === 'string') {
		runners = runners.split(',');
	}
	if (!Array.isArray(runners)) {
		return ['axe'];
	}
	runners = runners
		.map(runner => String(runner).trim())
		.filter(runner => validRunners.includes(runner));
	return runners.length ? runners : ['axe'];
}
