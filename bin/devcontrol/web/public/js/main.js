/*
    Copyright (c) Rafael Sánchez
    This file is part of 'DevControl'
    a very simple Home Automation app.
*/

import * as mc from "./miscel.js";

// Default page refresh in seconds
var REFRESH_INTERVAL = 5;

// Object to keep the different wol info cells until waiting counter expired,
// while waiting for PC to be `up` after sending a WOL packet
var WOL_REFRESH_COUNT = {};

// Seconds to keep `waiting for response` after sending a WOL packet
const WAIT_4_WOL = 30;

var STATUS     = {};
var DEVICES    = {};
var SCRIPTS    = {};
var ST_DAEMONS = {};
var UI_INITIALIZED = false;

// Prompt message when switching on a Zigbee:
const zigbee_on_msg_EN =`
Brightness:  1...10
    Leave blank for default brightness

Timer:
    -Ns\t  (N seconds)
    -Nm\t  (N minutes)
    -N \t  (N minutes)
    -Nh\t  (N hours)

You can enter one or both parameters, for example
for brighness 3 and timer 1/2 h:

    3  -0.5h`;
const zigbee_on_msg_ES =`
Brillo:  1...10
    Dejar en blanco para brillo por defecto

Temporizador:
    -Ns\t  (N segundos)
    -Nm\t  (N minutos)
    -N \t  (N minutos)
    -Nh\t  (N horas)

Puedes entrar uno o ambos parámetros, ejemplo
para brillo 3 y temporizador 1/2 h:

    3  -0.5h`;

// WOL PCs
async function do_wol(event){

    if ( ! confirm('CONFIRMAR el envío de señal para despertar (Wake on LAN)') ){
            return;
    }

    const btn = event.target;

    // example 'bt_Amplifier'
    const wol_id = btn.id.slice(3,);

    const ans = await mc.send_cmd( 'wol {"target": "' + wol_id + '", "command":"send"}' );

    // Highlights the button for a second
    btn.className = 'ctrl_button_highlighted';
    setTimeout(function(){
            btn.className = 'ctrl_button';
        }, 1000);

    // Button to gray until refresh
    btn.style.borderColor = 'darkgray';

    if ( ans.toLowerCase().includes('sending') ){
        const info_cell = document.getElementById('info_' + wol_id);
        info_cell.innerHTML = 'waiting for ping response ...';
        WOL_REFRESH_COUNT[wol_id] = WAIT_4_WOL;
    }

}


function wol_refresh(){

    for (const dev_id in DEVICES.wol) {

        const btn = document.getElementById('bt_' + dev_id);

        let ping = '';
        try {
            ping = STATUS.wol[dev_id]["state"].toLowerCase();
        } catch (error) {
            console.error(dev_id, STATUS.wol[dev_id], "Error getting key 'state':", error);
            continue;
        }

        if (!ping){
            continue;
        }

        const is_Up = ping.includes('on') || ping.includes('up') || ping == '1';

        // Button color
        let onoff = "off"
        if ( is_Up  ){
            onoff = "on"
        }
        mc.btn_color(btn, onoff);

        // Info cell
        //console.log(WOL_REFRESH_COUNT);
        if ( WOL_REFRESH_COUNT[dev_id] <= 0 || is_Up ){
            const info_cell = document.getElementById('info_' + dev_id);
            info_cell.innerHTML = ping;
            WOL_REFRESH_COUNT[dev_id] = 0;

        // Still `waiting for response` do not change info cell
        }else{
            WOL_REFRESH_COUNT[dev_id] -= ( WAIT_4_WOL / REFRESH_INTERVAL );
        }
    }
}


// PLUGS
async function do_plug_toggle(event){

    const btn = event.target;

    // example 'bt_Plug_01'
    const plug_id = btn.id.slice(3,);

    // confirm switching
    if ( btn.style.color != 'darkgray' ) {

        if ( ! confirm('CONFIRMAR el cambio') ){
                return;
        }

    }else{

        alert('El enchufe NO responde');
        return;
    }

    const ans = await mc.send_cmd( 'plug {"target": "' + plug_id + '", "command": "toggle"}' );


    // Highlights the button for a while
    btn.className = 'ctrl_button_highlighted';
    setTimeout(function(){
            btn.className = 'ctrl_button';
        }, 4000);

    // Button to gray until refresh
    btn.style.borderColor = 'darkgray';
}


function plugs_refresh(){

    for (const dev_id in DEVICES.plugs) {

        const btn = document.getElementById('bt_' + dev_id);

        // Button color
        let onoff = '';
        try {
            onoff = STATUS.plugs[dev_id]["state"].toLowerCase();
        } catch (error) {
            console.error(dev_id, STATUS.plugs[dev_id], "Error getting key 'state':", error);
            continue;
        }

        if (!onoff){
            continue
        }

        mc.btn_color(btn, onoff);
    }
}


// SCRIPTS
async function do_script(event){

    if ( ! confirm('CONFIRMAR la ejecución del script') ){
        return;
    }

    const btn = event.target;

    // example 'bt_Amplifier'
    const script_id = btn.id.slice(3,);

    const response = await mc.send_cmd( 'script {"target": "' + script_id + '", "command": "run"}' );
    //alert('response was: ' + response);

    // Button to gray until refresh
    btn.style.borderColor = 'darkgray';
}


function scripts_refresh(){

    for (const dev_id in SCRIPTS) {

        const btn = document.getElementById('bt_' + dev_id);

        // Button color
        let onoff = '';
        try {
            onoff = STATUS.scripts[dev_id]["state"].toLowerCase();
        } catch (error) {
            console.error(dev_id, STATUS.scripts[dev_id], "Error getting key 'state':", error);
            continue;
        }

        if (!onoff){
            continue
        }

        mc.btn_color(btn, onoff);
    }
}


// ZIGBEES
async function do_zigbee(event){

    // example 'bt_Amplifier'
    const btn = event.target;
    const z_id = btn.id.slice(3,);

    let params = null;

    let zst = '';
    try {
        zst = STATUS.zigbees[z_id]["state"].toLowerCase();
    } catch (error) {
        console.error(z_id, STATUS.zigbees[z_id], "(do_zigbee) Error getting key 'state':", error);
        return
    }

    if ( zst == 'off' ){
        params = prompt(zigbee_on_msg_ES);
    }

    let cmd = ''

    // off --> on
    if (zst == 'off'){

        console.log('current state: off');

        cmd = `zigbee {"target": "${z_id}", "command": "on"}`
        if (params){
            cmd = `zigbee {"target": "${z_id}", "command": "on ${params}"}`
        }

    // on --> ...?
    }else if (zst == 'on'){

        console.log('current state: on');

        const do_apagar = confirm('REAJUSTAR [Cancelar] o APAGAR [Aceptar]?');

        // on --> off
        if (do_apagar){
            cmd = `zigbee {"target": "${z_id}", "command": "off"}`

        // on --> reajuste
        }else{
            params = prompt(zigbee_on_msg_ES);
            if (params){
                cmd = `zigbee {"target": "${z_id}", "command": "on ${params}"}`
            }
        }
    }

    if (cmd){
        const response = await mc.send_cmd( cmd );
        console.log('response was: ' + response);
        // Button to gray until refresh
        btn.style.borderColor = 'darkgray';
    }
}


function zigbees_refresh(){

    for (const dev_id in DEVICES.zigbees) {

        const btn = document.getElementById('bt_' + dev_id);

        // Button color
        let onoff = '';
        try {
            onoff = STATUS.zigbees[dev_id]["state"].toLowerCase();
        } catch (error) {
            console.error(dev_id, STATUS.zigbees[dev_id], "Error getting key 'state':", error);
            continue;
        }

        if (!onoff){
            continue
        }

        mc.btn_color(btn, onoff);

        // Info cell
        const timer = STATUS.zigbees[dev_id]['timer'];
        if (timer){
            document.getElementById('info_' + dev_id).innerHTML += '<br>' + timer;
        }
    }
}


// STATUS DAEMONS
function st_daemons_refresh(){

    for (const sd_id in ST_DAEMONS) {

        const btn = document.getElementById('bt_' + sd_id);

        let outdated_seconds = ST_DAEMONS[sd_id]["outdated_seconds"]
        if ( ! outdated_seconds ) {
            outdated_seconds = 60;
        }

        const alerts = ST_DAEMONS[sd_id]["alerts"];

        let st = {};
        try {
            st = STATUS["status_daemons"][sd_id]["state"];
            // Example:
            // sd_id: "QNAP TS-228"
            // state: {cpu_temp: 61, hdd_temp: 42, hdd_state: "active", time: "20260521T221502"}
        }catch (error) {
            console.error(sd_id, STATUS["status_daemons"][sd_id], "Error getting key 'state':", error);
            continue;
        }

        if ( ! mc.isPlainObject(st) ){
            continue;
        }

        document.getElementById('info_' + sd_id).innerHTML = '';

        const outdated = mc.older_than( st.time, outdated_seconds);
        if (outdated) {
            document.getElementById('info_' + sd_id).innerHTML = '--';
            mc.btn_color(btn, 'gray');
            console.log(sd_id + ' OUTDATED timestamp: ' + st.time);
            return
        }

        let alert = false;

        for (const [key, value] of Object.entries(st)) {

            if (key=='time'){
                continue
            }

            document.getElementById('info_' + sd_id).innerHTML += key + ': ' + value;

            if ( alerts[key].max !== null && value >= alerts[key].max){
                document.getElementById('info_' + sd_id).innerHTML += ' (max: ' + alerts[key].max + ')';
                console.log(key, value, 'max alert')
                alert = true;
            }
            if ( alerts[key].min !== null && value >= alerts[key].min){
                document.getElementById('info_' + sd_id).innerHTML += ' (min: ' + alerts[key].min + ')';
                console.log(key, value, 'min alert')
                alert = true;
            }

            document.getElementById('info_' + sd_id).innerHTML += '<br>';
        }

        if (alert){
            mc.btn_color(btn, 'alert');
        }else{
            mc.btn_color(btn, 'green');
        }
    }
}


// MAIN REFRESH
async function do_refresh() {

    let warning_msg = '';

    if (await mc.try_connection()) {

        STATUS = await mc.send_cmd('get_status');
        //console.log('get_status:', STATUS);

        if ( mc.isPlainObject(STATUS) ) {

            if ( mc.older_than(STATUS.timestamp, 30) ) {
                warning_msg = 'received data is obsolete';
                mc.display_warning_and_hide_sections(true, warning_msg);

            }else{
                mc.display_warning_and_hide_sections(false);

                wol_refresh();
                plugs_refresh();
                scripts_refresh();
                zigbees_refresh();
                st_daemons_refresh();
            }

        }else{
            warning_msg = 'bad received data';
            mc.display_warning_and_hide_sections(true, warning_msg);
        }

    }else{
        warning_msg = 'no response from backend';
        mc.display_warning_and_hide_sections(true, warning_msg);
    }
}


// --- MAIN ---

function prepara_botones(){

    document.getElementById("but_tools_toggle").   addEventListener("click", mc.tools_toggle);
    document.getElementById("but_backend_restart").addEventListener("click", backend_restart);
    document.getElementById("but_z2mqtt_restart"). addEventListener("click", z2mqtt_restart);
}


async function startApp() {

    const isConnected = await mc.try_connection();
    if (! isConnected ) {
        const warning_msg = 'Server not detected. Retrying in 5 s ...';
        mc.display_warning_and_hide_sections(true, warning_msg);
        setTimeout(startApp, 5000); // w/o location.reload()
        return;
    }

    if (! UI_INITIALIZED) {
        const success = await do_initialize_UI();
        if (!success) {
            setTimeout(startApp, 5000);
            return;
        }
    }

    startPolling();
}


async function do_initialize_UI() {

    function read_ui_positions() {

        function update_ui_positions(item_type, items) {

            let btn_handler = null;
            if ( item_type.includes('wol') ){
                btn_handler = do_wol;
            }else if ( item_type.includes('plug') ){
                btn_handler = do_plug_toggle;
            }else if ( item_type.includes('script') ){
                btn_handler = do_script;
            }else if ( item_type.includes('zigbee') ){
                btn_handler = do_zigbee;
            }

            for ( const [item, props] of Object.entries(items) ) {

                const ui_position = props.ui_position

                if (ui_position) {
                    ui_positions.push({
                        'item':         item,
                        'type_of_item': item_type,
                        'props':        props,
                        'ui_position':  ui_position,
                        'btn_handler':  btn_handler
                    });
                }
            }
        }

        let ui_positions = [];

        // 1. DEVICES tiene varios tipos: wol, plugs, zegbbes
        // tipos de device válidos
        const d_types = ['wol', 'plugs', 'zigbees'];
        for ( const [d_type, items] of Object.entries(DEVICES) ) {

            if ( d_types.includes(d_type) ){
                update_ui_positions(d_type, items)
            }
        }
        // 2. SCRIPTS
        update_ui_positions('scripts', SCRIPTS)
        // 3. STATUS_DAEMONS
        update_ui_positions('st_daemons', ST_DAEMONS)

        // Hay que ordenarla, ejemplo
        //  [
        //      ["altavoces FIRtro salón", 11],
        //      ["altavoces terraza", 14],
        //      ["LUCES Billy estudio", 2],
        //      ["altavoces estudio", 12],
        //      ["altavoces dormitorio", 13]
        //  ]


        ui_positions.sort((a, b) => a.ui_position - b.ui_position);

        mc.set_custom_items( ui_positions);

        console.log('CUSTOM ITEMS', mc.CUSTOM_ITEMS);
    }


    try {

        DEVICES     = await mc.send_cmd('get_config {"section": "devices"}');
        SCRIPTS     = await mc.send_cmd('get_config {"section": "scripts"}');
        ST_DAEMONS  = await mc.send_cmd('get_config {"section": "status_daemons"}');

        const conf  = await mc.send_cmd('get_config {"section": "refresh"}');

        if ( !mc.isPlainObject(DEVICES)   ||
             !mc.isPlainObject(SCRIPTS)   ||
             !mc.isPlainObject(ST_DAEMONS) ) {
            throw new Error("Bad config data");
        }
        console.log('DEVICES:',     DEVICES);
        console.log('SCRIPTS:',     SCRIPTS);
        console.log('ST_DAEMONS:',  ST_DAEMONS);

        read_ui_positions();

        REFRESH_INTERVAL = conf.web_polling_interval || 5;

        await mc.prepare_section('div_custom', 'Custom');
        await mc.prepare_section('div_zigbees', 'Zigbees');
        await mc.prepare_section('div_wol', 'WoL');
        await mc.prepare_section('div_plugs', 'Plugs');
        await mc.prepare_section('div_scripts', 'Scripts');
        await mc.prepare_section('div_status_daemons', 'Status Daemons');

        await mc.make_buttons('wol', DEVICES.wol, do_wol);
        for (const wol_id in DEVICES.wol){
            WOL_REFRESH_COUNT[DEVICES.wol] = 0;
        }
        await mc.make_buttons('plugs', DEVICES.plugs, do_plug_toggle);
        await mc.make_buttons('zigbees', DEVICES.zigbees, do_zigbee);
        await mc.make_buttons('scripts', SCRIPTS, do_script);
        await mc.make_buttons('status_daemons', ST_DAEMONS, null);
        await mc.make_custom_buttons();

        UI_INITIALIZED = true;
        return true;

    } catch (error) {
        console.error("Error building the UI:", error);
        return false;
    }
}


function startPolling() {
    // Here we use an autoexec function so that the first refresh is inmediate
    (async function pulse() {
        await do_refresh();
        setTimeout(pulse, REFRESH_INTERVAL * 1000);
    })();
}


async function z2mqtt_restart(){

    if ( confirm('Seguro que quieres REINICAR el servicio Zigbee2MQTT?') ){
        const tmp = await mc.send_cmd("z2mqtt_restart");
        alert(tmp);
    }
}


async function backend_restart(){

    if ( confirm('Seguro que quieres REINICAR el BACKEND?') ){
        const tmp = await mc.send_cmd("backend_restart");
        alert(tmp);
    }
}


prepara_botones();

startApp();
