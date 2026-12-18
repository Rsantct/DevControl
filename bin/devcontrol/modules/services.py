#!/usr/bin/env python3

# Copyright (c) Rafael Sánchez
# This file is part of 'DevControl'
# a very simple Home Automation app.

""" services management functions
"""

import  subprocess
import  threading
import  time

_z2mqtt_lock = threading.Lock()
z2mqtt_cooldown_secs = 25.0
_last_zigbee2mqtt_restart_ts = 0.0


def zigbee2mqtt_restart() -> tuple[bool, int, str]:
    """ Auxiliar para reiniciar el bridge Zegbee2MQTT en caso de
        comportamiento anormal.

        La bandera -n (--non-interactive) en sudo garantiza que,
        si faltara permiso o hubiera un error de configuración,
        falle de inmediato en vez de quedarse esperando una contraseña en stdin.

        Devuelve el resultado en una tupla:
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
        return (
            False, 409,
            "Ya hay un reinicio de zigbee2mqtt en curso."
        )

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
                "Servicio zigbee2mqtt reiniciado correctamente"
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


def backend_restart() -> tuple[bool, int, str]:
    """ Auxiliar para reiniciar el backend a lo bestia.
    """

    def do_restart(delay=1):

        time.sleep(delay)

        try:
            result = subprocess.run(
                ["/usr/bin/sudo", "-n", "/usr/bin/systemctl", "restart", "devcontrol.service"],
                capture_output=True,
                text=True,
                timeout=30,
                check=False,
            )

            if result.returncode == 0:
                return (
                    True, 200,
                    "devcontrol.service reiniciado correctamente"
                )

            err = (result.stderr or result.stdout).strip()
            return (
                False, 500,
                f"Error al reiniciar devcontrol: {err}"
            )

        except subprocess.TimeoutExpired:
            return (
                False, 504,
                "Tiempo de espera agotado al reiniciar devcontrol.service."
            )

    job = threading.Thread( target=do_restart )
    job.start()

    return 'Ordered. Please wait a few ...'

