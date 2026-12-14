## Reinicio del backend Python

En caso de falta de respuesta del backend, la página web de control dispone de un botón para intentar su reinicio.

## Reinicio de `Zigbee2MQTT`

En ocasiones el servicio **`zigbee2mqtt`** puede quedar congelado o fallar la comunicación con algunos devices, para reiniciarlo disponemos de un botón en la página web de control.


## Ajustar permisos

Los comandos `systemctl restart xxxxxx.service` necesitan permisos **sudo**. Para poder ejecutarlos sin necesidad de proporcionar una contraseña de forma interactiva debemos preparar permisos especiales para el usuario `/home/shome`

Desde una sesión sudo ejecutar lo siguiente:

    sudo visudo -f /etc/sudoers.d/shome
    
        shome ALL=(root) NOPASSWD: /usr/bin/systemctl restart zigbee2mqtt.service
        shome ALL=(root) NOPASSWD: /usr/bin/systemctl restart devcontrol.service
    
    sudo chown root:root /etc/sudoers.d/shome
    sudo chmod 0440 /etc/sudoers.d/shome
    
Comprobar:

    sudo visudo -c

Debe mostrar **`OK`**

Comprobar que, aunque el usuario `shome` no sea _sudoer_, podemos reiniciar un servicio desde una nueva sesión de terminal:

    shome@rpi3clac:~ $ sudo -n /usr/bin/systemctl restart zigbee2mqtt.service
    shome@rpi3clac:~ $ systemctl status zigbee2mqtt.service 
    ● zigbee2mqtt.service - servicio zigbee2mqtt
         Loaded: loaded (/etc/systemd/system/zigbee2mqtt.service; enabled; preset: enabled)
         Active: active (running) since Mon 2026-12-14 13:48:52 CET; 26s ago
       Main PID: 30362 (node)
          Tasks: 11 (limit: 1568)
            CPU: 11.462s
         CGroup: /system.slice/zigbee2mqtt.service
                 └─30362 /usr/bin/node index.js



