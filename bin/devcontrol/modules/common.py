#!/usr/bin/env python3

# Copyright (c) Rafael Sánchez
# This file is part of 'DevControl'
# a very simple Home Automation app.

""" common functions
"""

import  sys
import  os
import  subprocess
from    pathlib     import Path
import  threading
import  yaml
import  json
import  time
from    datetime    import datetime, timezone

from    fmt         import Fmt
import  wol
import  plugs
import  scripts
import  zigbees
import  status_daemons
import  crontool

_MY_DIR     = os.path.dirname(__file__)

LOGDIR      = f'{_MY_DIR}/../log'
LOGPATH     = f'{LOGDIR}/devcontrol.log'
CFGPATH     = Path(__file__).resolve().parent.parent / "config.yml"
STATUSPATH  = f'{_MY_DIR}/../.status'
CONFIG      = {}


_z2mqtt_lock = threading.Lock()
z2mqtt_cooldown_secs = 25.0
_last_zigbee2mqtt_restart_ts = 0.0

_cfg_lock = threading.Lock()

def init():
    """ You must call this from the main program after import common,
        BUT DO NOT call this inside this module.

        This way you avoid circular imports issues if other modules
        imported here also import this module.

        If you execute this  module from command line,
        then __main__ will do it for you, se below.
    """

    global STATUS, CONFIG

    if not os.path.isdir(LOGDIR):
        os.mkdir(LOGDIR)

    CONFIG = config_read()
    jc = threading.Thread(target=config_update_loop)
    jc.start()

    print(f'{Fmt.BOLD}{Fmt.BLUE}\n------------ CONFIG:{Fmt.END}')
    print(f'{Fmt.BLUE}{ json.dumps(CONFIG, indent=2) }\n{Fmt.END}')

    STATUS = { 'wol': {}, 'plugs': {}, 'scripts': {}, 'zigbees': {}, 'status_daemons': {} }


def zigbee2mqtt_restart() -> tuple[bool, int, str]:
    """ Auxiliar para reiniciar el bridge Zegbee2MQTT en caso de
        comportamiento anormal.

        La bandera -n (--non-interactive) en sudo garantiza que,
        si faltara permiso o hubiera un error de configuración,
        falle de inmediato en vez de quedarse esperando una contraseña en stdin.

        devuelve una tupla:
            resultado (bool)
            código del resultado (int)
                409     reinicio en curso
                200     reinicio ordenando
                429     reinicio reciente, esperar
                500     error
                540     tiempo de espera agotado
            descriptivo (str)

    """

    global _last_zigbee2mqtt_restart_ts

    if not _z2mqtt_lock.acquire(blocking=False):
        return False, "Ya hay un reinicio de zigbee2mqtt en curso.", 409

    try:
        now = time.monotonic()
        elapsed = now - _last_zigbee2mqtt_restart_ts

        if _last_zigbee2mqtt_restart_ts > 0 and elapsed < z2mqtt_cooldown_secs:
            remaining = int(z2mqtt_cooldown_secs - elapsed) + 1
            return (
                False, 429,
                f"Reinicio reciente; espera {remaining} s antes de volver a intentarlo.",
            )

        result = subprocess.run(
            ["/usr/bin/sudo", "-n", "/usr/bin/systemctl", "restart", "zigbee2mqtt.service"],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )

        _last_zigbee2mqtt_restart_ts = time.monotonic()

        if result.returncode == 0:
            return (
                True, 200,
                "Servicio zigbee2mqtt reiniciado correctamente."
            )

        err = (result.stderr or result.stdout).strip()
        return (
            False, 500,
            f"Error al reiniciar zigbee2mqtt: {err}"
        )

    except subprocess.TimeoutExpired:
        return (
            False, 504,
            "Tiempo de espera agotado al reiniciar zigbee2mqtt.service."
        )

    finally:
        _z2mqtt_lock.release()


def config_update_loop(period=5):
    """ this called once and threaded
    """

    global CONFIG

    last_config_time: int | None = None

    while True:

        try:
            curr_config_time = CFGPATH.stat().st_mtime_ns

        except Exception as e:
            print(f'{Fmt.BOLD}ERROR reading stats from config.yml: {e}{Fmt.END}')
            time.sleep(period)
            continue


        if last_config_time is None or curr_config_time != _last_config_time:
            tmp = config_read()
            if tmp and isinstance(tmp, dict):
                CONFIG = tmp
            else:
                print(f'{Fmt.BOLD}ERROR reading config.yml{Fmt.END}')

        time.sleep(period)


def config_read():
    """ Read config.yml
        Returns a dictionary with a few tweaks

        (i) CONFIG is not processed here
    """

    def complete_sections():

        if 'devices' not in config:
            config["devices"] = {
                'plugs':    {},
                'wol':      {},
                'zigbees':  {}
            }

        if 'wol' not in config["devices"]:
            config["devices"]["wol"] = {}

        if 'plugs' not in config["devices"]:
            config["devices"]["plugs"] = {}

        if 'zigbees' not in config["devices"]:
            config["devices"]["zigbees"] = {}

        if 'scripts' not in config:
            config["scripts"] = {}

        if 'status_daemons' not in config:
            config["status_daemons"] = {}


    def refactor_zegbee_items():

        # replace 'zigbee_name' with 'friendly_name'
        for k, v in config["devices"]["zigbees"].items():
            config["devices"]["zigbees"][k]['friendly_name'] = v['zigbee_name']
            del  config["devices"]["zigbees"][k]['zigbee_name']

        # append 'scenes' for each item
        for k, v in config["devices"]["zigbees"].items():
            zname = v['friendly_name']
            config["devices"]["zigbees"][k]["scenes"] = get_zname_scenes(zname)

        # append zigbee propierty 'is_group'
        for k, v in config["devices"]["zigbees"].items():
            zname = v['friendly_name']
            if zigbees.z.is_group(zname):
                config["devices"]["zigbees"][k]["is_group"] = True
            else:
                config["devices"]["zigbees"][k]["is_group"] = False


    def fix_status_responses():
        """ Script status responses allow space or comma separated values
        """

        for script, values in config["scripts"].items():

            if 'responses' in values and values["responses"]:

                tmp = values["responses"]

                if type(tmp) == str:
                    if ',' in tmp:
                        tmp = [ x.strip() for x in tmp.split(',') ]
                    else:
                        tmp = tmp.split()

                elif type(tmp) != list:
                    raise Exception(f'Bad responses values in {script}')

                config["scripts"][script]["responses"] = tmp


    def fix_intervals():

        # Backend update interval 3...10 seconds, default 5.
        tmp = config["refresh"].get("backend_update_interval", 5)
        if tmp < 3:
            print(f'{Fmt.RED}(common) `backend_update_interval` forced to minimum 3 seconds.{Fmt.END}')
        elif tmp > 30:
            print(f'{Fmt.RED}(common) `backend_update_interval` forced to maximun 10 seconds.{Fmt.END}')
        config["refresh"]["backend_update_interval"] = min(max(3, tmp), 10)

        # Web client polling interval 2...10 seconds, default 3.
        tmp = config["refresh"].get("web_polling_interval", 3)
        if tmp < 3:
            print(f'{Fmt.RED}(common) `web_polling_interval` forced to minimum 2 seconds.{Fmt.END}')
        elif tmp > 30:
            print(f'{Fmt.RED}(common) `web_polling_interval` forced to maximun 10 seconds.{Fmt.END}')
        config["refresh"]["web_polling_interval"] = min(max(2, tmp), 10)


    config = {  'devices':  {
                    'plugs':    {},
                    'wol':      {},
                    'zigbees':  {}
                },
                'scripts':  {},
                'status_daemons': {}
             }

    try:
        # For a safe reading
        with _cfg_lock:
            with open(CFGPATH, 'r') as f:
                config = yaml.safe_load(f)

        complete_sections()
        refactor_zegbee_items()
        fix_status_responses()
        fix_intervals()

    except Exception as e:
        print(f'(devcontrol) ERROR processing {CFGPATH}: {str(e)}')

    return config


def status_read_from_disk():

    st = {}

    tries = 3
    while tries:

        try:
            with open(STATUSPATH, 'r') as f:
                st = json.loads( f.read() )
            break
        except:
            tries -= 1
            time.sleep(.1)

    if not tries:
        print(f'{Fmt.BOLD}(common.read_status) ERROR{Fmt.END}')

    return st


def status_dump_to_disk():

    tries = 3
    while tries:

        try:
            with open(STATUSPATH, 'w') as f:
                f.write( json.dumps(STATUS, indent=2) )
            break
        except:
            tries -= 1
            time.sleep(.2)

    if not tries:
        msg = '(common.status_dump_to_disk) ERROR'
        print(f'{Fmt.RED}{msg}{Fmt.END}')
        do_log(msg)
        return False

    else:
        print(f'{Fmt.GRAY}(common) dumping status to disk{Fmt.END}')
        return True


def is_integer(string):
    try:
        int(string)
        return True
    except:
        return False


def get_now_iso():
    """ ISO with (Z)ulu for Javascript: 2026-03-10T13:14:15Z
    """
    tmp = datetime.now(timezone.utc)
    return tmp.strftime('%Y-%m-%dT%H:%M:%SZ')


def clamp(n, minn=0, maxn=10):
    return max(minn, min(n, maxn))


def do_log(txt):
    with open(LOGPATH, 'a') as f:
        f.write(f'{get_now_iso()}; {txt}\n')


def get_zname_scenes(zname):
    """ get_zname_scenes('salon_libreria')
        Out[3]: [{'id': 0, 'name': 'off'}, {'id': 1, 'name': 'on'}]
    """

    def group_scenes(group):
        return group.get('scenes', [])


    def device_scenes(device):
        """ this is more complex than group scenes
        """
        scenes = []

        try:
            for k, v in device.get('endpoints', {}).items():
                tmp = v.get('scenes')
                if tmp:
                    scenes = tmp
                    break

        except Exception as e:
            print(f'{Fmt.RED}(common.get_zname_scenes) ERROR: {e}{Fmt.END}')

        return scenes


    scenes = []

    if zigbees.z.is_group(zname):
        z_found = next((x for x in zigbees.z.GROUPS  if x['friendly_name'] == zname), None)
        if z_found:
            scenes = group_scenes(z_found)

    else:
        z_found = next((x for x in zigbees.z.DEVICES if x['friendly_name'] == zname), None)
        if z_found:
            scenes = device_scenes(z_found)

    return scenes


def get_section(section):
    """ This is for web clients. We only allow to get config data
        for devices, scripts or the refresh.web_polling_interval
    """

    res = {}

    if section in ['devices', 'scripts', 'status_daemons']:
        res = CONFIG.get(section, {})

    elif section == 'refresh':
        # web frontend resfres interval
        res['web_polling_interval'] = CONFIG.get('refresh').get('web_polling_interval', 3)

    return res


def status_refresh_all():
    """ This is blocking and it takes a while,
        so be careful with the modules responses bahavoir
    """

    global STATUS

    wol_keys            = CONFIG.get("devices", {}).get("wol",   {}).keys()
    plug_keys           = CONFIG.get("devices", {}).get("plugs", {}).keys()
    zigbees_keys        = CONFIG.get("devices", {}).get("zigbees", {}).keys()
    scripts_keys        = CONFIG.get("scripts", {}).keys()
    status_daemons_keys = CONFIG.get('status_daemons', {}).keys()


    print(f'{Fmt.GRAY}{Fmt.BOLD}(common) ---------------- refresh ALL) ---------------- {Fmt.END}')

    print(f'{Fmt.GRAY}(common) refresh wol ...{Fmt.END}')
    for wol_id in wol_keys:
        try:
            ans = wol.manage_wol( {"target": wol_id, "command": "ping"} )
            STATUS["wol"][wol_id] = {'state': ans, 'timestamp': get_now_iso()}
        except Exception as e:
            do_log(f'{wol_id} / ping exception: {e}')

    print(f'{Fmt.GRAY}(common) refresh plugs ...{Fmt.END}')
    for plug_id in plug_keys:
        try:
            ans = plugs.manage_plug( {"target": plug_id, "command": "status"} )
            STATUS["plugs"][plug_id] = {'state': ans, 'timestamp': get_now_iso()}
        except Exception as e:
            do_log(f'{plug_id} / plug status exception: {e}')

    print(f'{Fmt.GRAY}(common) refresh scripts ...{Fmt.END}')
    for script_id in scripts_keys:
        try:
            ans = scripts.manage_script( {"target": script_id, "command": "status"} )
            STATUS["scripts"][script_id] = {'state': ans, 'timestamp': get_now_iso()}
        except Exception as e:
            do_log(f'{script_id} / script status exception: {e}')

    print(f'{Fmt.GRAY}(common) refresh zigbees ...{Fmt.END}')
    for z_id in zigbees_keys:
        try:
            ans = zigbees.manage_zigbee( {"target": z_id, "command": "status"} )
            STATUS["zigbees"][z_id] = {'state': ans, 'timestamp': get_now_iso()}
        except Exception as e:
            do_log(f'{z_id} / zigbee status exception: {e}')

    print(f'{Fmt.GRAY}(common) refresh status_daemons ...{Fmt.END}')
    for d_id in status_daemons_keys:
        try:
            ans = status_daemons.read_status_deaemon(d_id)
            STATUS["status_daemons"][d_id] = {'state': ans, 'timestamp': get_now_iso()}
        except Exception as e:
            do_log(f'{d_id} daemon status exception: {e}')

    print(f'{Fmt.GRAY}(common) getting timestamp ...{Fmt.END}')
    STATUS["timestamp"] = get_now_iso()

    printa_STATUS()


def printa_STATUS():

    print(f'{Fmt.BLUE}(common) all devices STATUS:')

    for k1, v1 in STATUS.items():
        if type(v1) == dict:
            for k2, v2 in v1.items():
                print(k2.ljust(30), v2)

    print(f'{Fmt.END}')


def dump_zigbees_schedule_to_crontab(simulate=True):
    """ Dump the configured Zigbee labels scheduling to the user crontab

        return: True if all schedules were loaded to crontab,
                else False
    """

    def make_cmd(zname, mode='off'):
        """ cron entry command """
        cmd = f'mosquitto_pub -h localhost -t "zigbee2mqtt/{zname}/set" -m \'{{"state": "{mode}"}}\''
        return cmd


    def make_cmt(zlabel, zname, mode):
        """ cron entry comment """
        return f'Zigbee: {zname} ({zlabel}) --> {mode.upper()}'


    def update_cron(cron, zlabel, zname, schedules, is_group):
        """ process schedulling for a Zigbee label entry
            return: True or False
        """

        results = []

        for sch_name, sch_slice in schedules.items():

            # Keep only one space and remove 0-padding so we can compare within crontab.
            # example:  00    01  *   *   *     --->    00 01 * * *
            sch_slice = ' '.join(sch_slice.split())

            if 'off' in sch_name:
                mode = 'off'
            elif 'on' in sch_name:
                mode = 'on'

            cmd = make_cmd(zname,  mode)
            cmt = make_cmt(zlabel, zname, mode)

            if crontool.job_exists( cron, cron_slice=sch_slice, cmd_patterns=(zname, f'"{mode}"') ):

                res = crontool.modify_jobs(
                    cron,
                    cron_slice=sch_slice,
                    cmd_patterns=(zname, f'"{mode}"'),
                    new_command=cmd,
                    new_schedule=sch_slice,
                )

            else:

                res = crontool.add_new_job(
                    cron,
                    command=cmd,
                    schedule=sch_slice,
                    comment=cmt,
                )

            results.append( res["success"] )

        return all(results)


    my_cron = crontool.get_cron()
    print(f'{Fmt.MAGENTA}\n(common) dump zigbee to crontab ---- ORIGINAL:')
    print(my_cron)
    print(f'{Fmt.END}')

    results = []


    ## First off all let's remove any job for each Zigbee under CONFIG
    for zlabel, zparams in CONFIG['devices']['zigbees'].items():
        zname     = zparams.get('friendly_name', '')
        crontool.remove_jobs( cron=my_cron, patterns=(zname,) )

    print(f'{Fmt.MAGENTA}\n(common) dump zigbee to crontab ---- CLEARED:')
    print(my_cron)
    print(f'{Fmt.END}')

    # Now update the configured schedules
    for zlabel, zparams in CONFIG['devices']['zigbees'].items():

        schedules = zparams.get('schedule', {})
        zname     = zparams.get('friendly_name', '')
        is_group  = zparams.get('is_group', False)

        if not schedules:
            continue

        res = False

        # Groups
        if is_group:

            zmembers = zigbees.z.get_miembros_de_grupo(zname)
            zmembers = [ x.get('friendly_name', '') for x in zmembers]

            for zmember in zmembers:
                res = update_cron(my_cron, zlabel, zmember, schedules, is_group)

        # Individual devices
        else:

            res = update_cron(my_cron, zlabel, zname, schedules, is_group)

        results.append(res)

    print(f'{Fmt.MAGENTA}\n(common) dump zigbee to crontab ---- UPDATED:')
    print(my_cron)
    print(f'{Fmt.END}')

    if all( results ):

        if my_cron:

            my_crontab_prettified = crontool.write_cron_prettified(my_cron, simulate=simulate)
            if my_crontab_prettified:
                print('\n---- PRETTIFIED CRONTAB:')
                print(my_crontab_prettified)
                print('----')
                do_log('write_cron_prettified; done')
                return True

            else:
                print(f'{Fmt.RED}write_cron_prettified failed{Fmt.END}')
                do_log('write_cron_prettified; failed')
                return False

        # void crontab
        else:
            print(f'{Fmt.RED}dump_zigbees_schedule_to_crontab IS EMPTY !!!{Fmt.END}')
            do_log('dump_zigbees_schedule_to_crontab; skipped because empty crontab')
            return False

    else:
        print(f'{Fmt.RED}dump_zigbees_schedule_to_crontab failed{Fmt.END}')
        do_log('dump_zigbees_schedule_to_crontab; failed')
        return False


if __name__ == "__main__":

    print('(common.py) running standalone')
    init()
