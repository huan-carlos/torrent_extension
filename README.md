# Detector de Magnet

Extensão para Chrome e Edge (111 ou mais recente) que mostra os links `magnet:` da página aberta, em tempo real, e permite copiá-los. Nada sai do navegador.

## Instalar

1. Abra `chrome://extensions` (Chrome) ou `edge://extensions` (Edge).
2. Ligue o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e escolha a pasta `extension/`.
4. Recarregue as abas que já estavam abertas.

O número no ícone é a quantidade de links. Clique nele para ver a lista e copiar.

## Testes

```bash
npm install
npx playwright install chromium
npm test            # extração e regras da lista
npm run test:e2e    # extensão carregada no Chromium
```

## Limitações

- O conteúdo de arquivos `.js` externos não é lido; o link só aparece quando o site o usa.
- Link ofuscado (base64, concatenação) só aparece quando o site o gera.
- Respostas com mais de 2 MB e streams (`text/event-stream`) não são inspecionadas.
- Shadow DOM fechado, Web Workers e WebSocket não são observados.
- Não funciona nas páginas internas do navegador nem nas lojas de extensões.
- Em arquivos locais (`file://`), é preciso ligar "Permitir acesso a URLs de arquivo" nos detalhes da extensão.
