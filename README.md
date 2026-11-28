# Mods do Studio Catshroom para o Claude Code

Três mods para o app de desktop do Claude Code (aba Code). Instale só os que quiser.

| Mod | O que faz |
|---|---|
| `sessoes-visuais` | Painel **Sessões**: mostra o que está processando (anel e brilho verde), o que espera uma decisão sua (rosa, com aviso), o cache quente com contagem regressiva, as sessões frias e as arquivadas. Clique num título para abrir a sessão; o menu ⋯ renomeia, fixa, arquiva e mais. Também pode ficar como uma faixa acima da caixa de mensagem. |
| `tema-catshroom` | 8 temas do App Catshroom (Uva, Menta, Morango, Âmbar, Oceano, Noite, Floresta, Algodão-doce) e 3 da Loja (Neo claro, Neo escuro, Clássico). |
| `CacheWarmer` | Aquecedor de cache: quando a sessão fica parada perto de expirar o cache, manda um ping curto que o renova. Liga e desliga pelo toggle do painel Sessões ou por `/aquecer`. |

## Instalar

Peça ao seu Claude Code para rodar este comando (ou rode você num terminal):

```
claude plugin marketplace add catshroom-studio/catshroom-claude-mods; claude plugin install sessoes-visuais@catshroom-claude-mods --scope user; claude plugin install tema-catshroom@catshroom-claude-mods --scope user; claude plugin install CacheWarmer@catshroom-claude-mods --scope user
```

Depois rode `/reload-plugins` nas sessões já abertas (as novas já começam com os mods). Para instalar só alguns, apague do comando as partes `claude plugin install ...` dos que não quiser.

**No app de desktop, sem terminal:** clique em **+** ao lado da caixa de mensagem, **Plugins**, **Add marketplace** com `catshroom-studio/catshroom-claude-mods`, e **Add plugin** para cada mod.

## Comandos

- `/sessoes faixa | painel | mini | fechar`: onde o painel Sessões aparece.
- `/tema-catshroom <nome>`: troca o tema (sem nome, vai para o próximo). Nomes: `uva`, `menta`, `morango`, `ambar`, `oceano`, `noite`, `floresta`, `algodao`, `neo-claro`, `neo-escuro`, `classico`.
- `/aquecer on | off | status`: o aquecedor desta sessão.

## Limites

- Feito para o **app de desktop no Windows**. Abrir sessões por clique, a lista de arquivadas e o gerenciamento usam recursos do app de desktop; no terminal o painel mostra o básico.
- O painel lê os arquivos de conversa em `~/.claude/projects` e os registros de sessão do app. Nada sai do seu computador.
- O `CacheWarmer` gasta um pouco do seu uso a cada ping (um pedido curto que reaproveita o cache).
