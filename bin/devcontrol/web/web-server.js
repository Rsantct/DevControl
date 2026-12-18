/*
    Copyright (c) Rafael Sánchez
    This file is part of 'DevControl'
    a very simple Home Automation app.
*/

const express = require('express');
const net = require('net');
const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const os = require('os');

const app = express();
var   WEB_PORT = 8085;

const CONFIG_PATH = path.join(os.homedir(), 'bin/devcontrol/config.yml');
var   CONFIG = {}

// Load config yaml
try {
    const fileContents = fs.readFileSync(CONFIG_PATH, 'utf8');
    CONFIG = yaml.load(fileContents);
    //console.log(CONFIG);
    WEB_PORT = CONFIG.web_port;

} catch (e) {
    console.error("error reading YAML:", e);
    return null;
}

const BACKEND_TIMEOUT = CONFIG.web_backend_timeout || 5000;

// Command line option '-v' VERBOSE
let verbose     = false;
process.argv.slice(2).forEach(opt => {
    if (opt === '-v') {
        verbose = true;
        console.log('(verbose mode)')
    }
});


// tcp bridge (promised to use async/await)
function systemSocket(cmd, timeoutMs = BACKEND_TIMEOUT) {
    return new Promise((resolve, reject) => {
        const client = new net.Socket();
        const chunks = [];
        let settled = false;

        const finish = (err, data) => {
            if (settled) return;
            settled = true;
            client.destroy();
            if (err) reject(err);
            else resolve(data);
        };

        client.setTimeout(timeoutMs);

        client.connect(CONFIG.server_port, CONFIG.server_addr, () => {
            client.write(cmd);
        });

        client.on('data', (data) => {
            chunks.push(data);
        });

        client.on('end', () => {
            finish(null, Buffer.concat(chunks).toString('utf8'));
        });

        client.on('error', (err) => {
            finish(new Error(err.message));
        });

        client.on('timeout', () => {
            finish(new Error(`Timeout (${timeoutMs} ms) esperando a devcontrol`));
        });
    });
}


// Static files are found in the 'public/' folder
app.use(express.static('public'));
// we need json to listen commands in API RESTful style
app.use(express.json());

// API RESTful style
app.post('/api/command', async (req, res) => {

    const { command } = req.body;

    if (!command) {
        return res.status(400).json({ error: "no command found" });
    }

    try {
        const result = await systemSocket(command);
        if (verbose) {
            console.log('Rx:',  command);
            console.log('Tx:',  result);
        }

        // if backend is JSON, try to return JSON to frontend
        try {
            res.json(JSON.parse(result));
        // else plain text
        } catch {
            res.send(result);
        }

    } catch (error) {
        console.error(error.message);
        const isTimeout = error.message.toLowerCase().includes('timeout');
        res.status(isTimeout ? 504 : 500).json({
            error: isTimeout ? 'backend timeout' : 'backend error',
            detail: error.message
        });
    }
});


app.listen(WEB_PORT, () => {
    console.log(`Node.js server active at port ${WEB_PORT}`);
    console.log(`Reading config at: ${CONFIG_PATH}`);
});
