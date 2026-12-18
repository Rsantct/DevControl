/*
    Copyright (c) Rafael Sánchez
    This file is part of 'DevControl'
    a very simple Home Automation app.
*/

export var CUSTOM_ITEMS = [];

export function set_custom_items(x){
    CUSTOM_ITEMS = x
}


// Aux to schedule cell text
function sched_dict_2_string( d ){

    //  d = {
    //      "switch_off": "00  11  02   * * *",
    //      "switch_on": ""                     // this will be discarded
    //  }

    // Convert to array and  filer empty values
    const resultados = Object.entries(d)
      .filter(([_, val]) => val.trim() !== "") // discarded if empty
      .map(([key, cronValue]) => {

        const parts = cronValue.trim().split(/\s+/);
        // switch_on / switch_off ---> ON / OFF
        const action = key.split('_')[1].toUpperCase();

        // Logic for 6 parts (sec min hour ...) or 5 parts (min hour ...)
        let timeStr, remaining;

        if (parts.length >= 6) {
          // 00(sec) 11(min) 02(hour) -> 02:11
          timeStr = `${parts[2]}:${parts[1]}`;
          remaining = parts.slice(3).join(" ");
        } else {
          // 11(min) 02(hour) -> 02:11
          timeStr = `${parts[1]}:${parts[0]}`;
          remaining = parts.slice(2).join(" ");
        }

        return `${action}: ${timeStr} ${remaining}`;
      });

    // Si hay varios a la misma hora (por ejemplo los zigbees están
    // reiterados), entonces nos quedamos con el primero
    let unicos = [];
    let tmp = '';
    //
    resultados.forEach(resultado => {
        const modo_hora = resultado.slice(0,7);
        if ( ! unicos.includes(modo_hora) ) {
            unicos.push(modo_hora);
            tmp += resultado + '\n';
        }
    });

    return tmp;
}


// Check if `x` is a non void object, e.g. a dictionary
export function isPlainObject(x) {
  return Object.prototype.toString.call(x) === '[object Object]';
}


export function  older_than (timestamp, seconds) {
    // timestamp must be done in ISO 8601 format, example:
    // 2026-03-10T11:48:46Z  (Z is optional for Zulu)
    const ms = seconds * 1000;
    const delta = new Date() - new Date(timestamp)
    return delta > ms
}


export async function send_cmd(cmd) {
    // Si la petición tarda más de 4 segundos, la cancelamos
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);

    try {
        const response = await fetch('/api/command', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ command: cmd }),
            signal: controller.signal
        });

        clearTimeout(timeoutId);

        if (!response.ok) throw new Error('backend error');

        const respuTxt = await response.text();

        try {
            return JSON.parse(respuTxt.replaceAll(': null', ': ""'));

        } catch {
            if (respuTxt.toLowerCase().includes('refused')){
                return 'server error'
            }else{
                return respuTxt;
            }
        }

    } catch (err) {
        // Differ on timeout or network error
        if (err.name === 'AbortError') {
            return 'server timeout';
        }
        return JSON.stringify({ error: true, reason: err.message });
    }
}


export async function try_connection() {
    const tmp = await send_cmd('hello');
    if (tmp == 'hi!') {
        return true
    }else{
        return false
    }
}


export function display_warning_and_hide_sections(yes=false, msg=null, isTimeout=false){

    const warningDiv = document.getElementById("div_warnings");
    const warningTd  = document.getElementById("td_warning_msg");

    // Recopila todos los id de los divs del body
    let div_ids = Array.from(document.body.querySelectorAll("div[id]"), (div) => div.id);
    // ignorando "div_warnings"
    div_ids = div_ids.filter((item) => item !== "div_warnings");

    if (yes){
        console.log(msg);

        warningDiv.style.display = 'block';
        //divs.forEach(id => document.getElementById(id).style.display = 'none');

        warningDiv.className = 'warning_box_error';

        if (isTimeout) {
            warningDiv.classList.add('warning_timeout');
            warningTd.innerHTML = `⚠️ <b>Timeout:</b> time out ...`;

        } else {

            if ( msg ){
                warningTd.innerHTML = `<b>Error:</b> ${msg}`;
            } else {
                warningTd.innerHTML = `❌ <b>Error:</b> no response from backend`;
            }
        }

    }else{

        warningDiv.style.display = 'none';
        div_ids.forEach(div_id => {
            const div = document.getElementById(div_id);
            // si hay botones en el div, lo muestra
            if ( div.querySelector("button") ) {
                div.style.display = 'block';
            }
        });
    }
}


export function btn_color(btn, color=''){
    //        color                         button
    //                          border      font    background
    //
    //  ''      /  gray         gray        gray    gray
    //  'on'    / 'green'       green       white   gray
    //  'off'   / 'red'         red         white   gray
    //  'alert' / 'red-red'     red         white   red

    color = color.toLowerCase();

    if (color == 'on' || color == 'green') {
        btn.style = 'initial';
        btn.style.borderColor = 'green';

    }else if (color == 'off' || color == 'red') {
        btn.style = 'initial';
        btn.style.borderColor = 'darkred';

    }else if (color == 'alert' || color == 'red-red') {
        btn.style = 'initial';
        btn.style.borderColor = 'darkred';
        btn.style.backgroundColor = 'maroon';

    }else if (color == 'gray') {
        btn.style.borderColor = 'darkgray';
        btn.style.color = 'darkgray';

    }else{
        btn.style.borderColor = 'darkgray';
        btn.style.color = 'darkgray';
    }
}


export async function prepare_section(div_id, section_title){

    let table   = document.createElement("table");
    table.id = div_id.replace('div', 'table');

    let theader = table.createTHead();
    let tbody   = table.createTBody();
    let hrow    = theader.insertRow();
    let h_title_cell = hrow.insertCell();
    let h_info_cell  = hrow.insertCell();

    // no mostramos título de secciones, es engorroso
    //h_title_cell.innerHTML = section_title;
    h_info_cell.innerHTML = ''

    document.getElementById(div_id).appendChild(table);
    document.getElementById(div_id).style.display = 'none';
}


export async function make_button(div_id, type_of_item, item, props, btn_handler) {
    //
    // Generates a button + info cell
    //

    // Skip any item having a defined 'ui_position'
    // except for those inside the 'custom' div
    if ( div_id != 'custom' ) {
        if (props.ui_position) {
            console.log('(make_button) skip positional button:', item)
            return;
        }
        console.log('(make_button)', item)

    }else{
        console.log('(make_button) positional button',  props.ui_position, item)
    }

    const table = document.getElementById('table_' + div_id)
    const tbody = table.querySelector("tbody");

    let row = tbody.insertRow();

    let butn_cell = row.insertCell();
    butn_cell.className = 'device_cell';

    let info_cell = row.insertCell();
    info_cell.className = 'info_cell';
    info_cell.id = 'info_' + item;

    let btn = document.createElement('button');
    btn.type = "button";
    btn.className = "ctrl_button";
    btn.id = 'bt_' + item;
    btn.innerHTML = item;
    btn.addEventListener('click', btn_handler);

    butn_cell.appendChild(btn);

    // display Zigbees schedule
    if ( type_of_item.includes('zigbee') ){

        const schedules = props.schedule;

        let sched_str = sched_dict_2_string( schedules );
        sched_str = sched_str.replace('\n', '<br>')

        info_cell.innerHTML = sched_str;
    }

    // display plug device schedule
    if ( type_of_item.includes('plug') ){

        const schedules = await send_cmd( 'plug {"target": "' + item + '", "command": "schedule", "schedule": "nice_list"}' );

        if ( Array.isArray(schedules) ){

            for (const s of schedules) {
                info_cell.innerHTML += s[1].padEnd(3, ' ').replace(' ', '&nbsp;') + ' ' + s[0] + '<br>';
            }

        }else{
            info_cell.innerHTML += '--'
        }
    }
}


export async function make_custom_buttons(){

    console.log('-------- Making CUSTOM buttons ...')

    for (const x of CUSTOM_ITEMS) {
        make_button('custom', x.type_of_item, x.item, x.props, x.btn_handler)
    }
}


export async function make_buttons(type_of_items, items, btn_handler){

    console.log('-------- Making buttons:', type_of_items)

    for ( const [item, props] of Object.entries(items) ) {
        const div_id = type_of_items
        make_button(div_id, type_of_items, item, props, btn_handler)
    }
}


export async function tools_toggle(){

    const curr = document.getElementById("but_backend_restart").style.display;

    if (curr=='none'){
        document.getElementById("but_backend_restart").style.display = 'inline-block';
        document.getElementById("but_z2mqtt_restart").style.display = 'inline-block';
    }else{
        document.getElementById("but_backend_restart").style.display = 'none';
        document.getElementById("but_z2mqtt_restart").style.display = 'none';
    }
}


export async function z2mqtt_restart(){

    if ( confirm('Seguro que quieres REINICAR el servicio Zigbee2MQTT?') ){
        const tmp = await send_cmd("z2mqtt_restart");
        alert(tmp);
    }
}


export async function backend_restart(){

    if ( confirm('Seguro que quieres REINICAR el BACKEND?') ){
        const tmp = await send_cmd("backend_restart");
        alert(tmp);
    }
}
