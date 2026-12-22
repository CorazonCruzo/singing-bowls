#!/usr/bin/env python3
"""Serve the self-contained instrument on loopback and open it when ready."""

import errno
from functools import partial
from http.client import HTTPConnection, HTTPException
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import webbrowser

PAGE = Path(__file__).resolve().parent / 'dist' / 'singing-bowls.html'
HOST = '127.0.0.1'
PORT = 5297


def open_page(port):
    path = '/' + PAGE.name
    url = f'http://{HOST}:{port}{path}'
    connection = HTTPConnection(HOST, port, timeout=4)
    try:
        connection.request('GET', path)
        response = connection.getresponse()
        if response.status != 200 or response.read() != PAGE.read_bytes():
            raise SystemExit('Не удалось проверить страницу. Пересоберите её командой python3 build.py.')
    finally:
        connection.close()
    print(f'Чаши готовы. {url}', flush=True)
    if not webbrowser.open_new_tab(url):
        print('Откройте адрес выше в браузере.')


def main():
    if not PAGE.is_file():
        raise SystemExit('Сначала выполните python3 build.py в папке проекта.')
    handler = partial(SimpleHTTPRequestHandler, directory=str(PAGE.parent))
    try:
        server = ThreadingHTTPServer((HOST, PORT), handler)
    except OSError as error:
        if error.errno != errno.EADDRINUSE:
            raise
        print(f'Порт {PORT} занят. Выбираю свободный порт.')
        server = ThreadingHTTPServer((HOST, 0), handler)
    with server:
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            open_page(server.server_port)
            print('Оставьте терминал открытым. Для остановки нажмите Ctrl+C.', flush=True)
            worker.join()
        finally:
            server.shutdown()


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        pass
    except (OSError, HTTPException) as error:
        raise SystemExit(f'Не удалось запустить локальный просмотр. {error}') from None
