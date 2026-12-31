# Snapshot de passivas — 25/12/2026

Código de desenvolvimento: árvore demonstrativa com 12 registros incluindo a raiz, seis novos efeitos ligados ao jogo e prévia visual não jogável. 155 testes passaram. A migração de saves fica para o fim. A árvore PoE completa ainda não está implementada.

O arquivo oficial da árvore não está incluído. Para reconstruir o código a partir dos 22 trechos, execute dentro desta pasta:

```sh
python3 -c "import base64,pathlib,tarfile,io; p=pathlib.Path('.'); data=base64.b64decode(''.join((p/f'{i:02}.txt').read_text() for i in range(22))); tarfile.open(fileobj=io.BytesIO(data),mode='r:gz').extractall('projeto')"
```

A pasta vendor/ da versão anterior precisa ser recuperada separadamente para abrir o jogo, pois não foi incluída neste snapshot. O export de PoE, necessário para a prévia visual, precisa ser fornecido localmente. Sem alterações em main.
