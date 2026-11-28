# Mods do Studio Catshroom para o Claude Code

Três mods para o app de desktop do Claude Code (aba Code). Instale só os que quiser.

| Mod | O que faz |
|---|---|
| `sessoes-visuais` | Painel **Sessões**: mostra o que está processando (anel e brilho verde), o que espera uma decisão sua (rosa, com aviso), o cache quente com contagem regressiva, as sessões frias e as arquivadas. Clique num título para abrir a sessão; o menu ⋯ renomeia, fixa, arquiva e mais. Também pode ficar como uma faixa acima da caixa de mensagem. |
| `tema-catshroom` | 8 temas do App Catshroom (Uva, Menta, Morango, Âmbar, Oceano, Noite, Floresta, Algodão-doce) e 3 da Loja (Neo claro, Neo escuro, Clássico). |
| `CacheWarmer` | Aquecedor de cache: quando a sessão fica parada perto de expirar o cache, manda um ping curto que o renova. Liga e desliga pelo toggle do painel Sessões ou por `/aquecer`. |

## Instalar

Este repositório é **privado**: você precisa ter sido convidado no GitHub e ter o GitHub configurado no seu computador (uma chave SSH, ou `gh auth login` seguido de `gh auth setup-git`). A instalação não pede senha.

**No app de desktop** (onde `/plugin` não funciona): clique em **+** ao lado da caixa de mensagem, depois **Plugins**, **Add marketplace** com `catshroom-studio/catshroom-claude-mods`, e então **Add plugin** para cada mod.

**Num terminal**, com o Claude Code aberto:

```
/plugin install sessoes-visuais --marketplace catshroom-studio/catshroom-claude-mods
```

**Num shell:**

```
claude plugin install sessoes-visuais --marketplace catshroom-studio/catshroom-claude-mods
```

Troque `sessoes-visuais` por `tema-catshroom` ou `CacheWarmer` para os outros. Responda `y` para adicionar o marketplace e escolha o escopo de usuário, para valer em todas as sessões. Depois rode `/reload-plugins` nas sessões já abertas.

## Comandos

- `/sessoes faixa | painel | mini | fechar`: onde o painel Sessões aparece.
- `/tema-catshroom <nome>`: troca o tema (sem nome, vai para o próximo). Nomes: `uva`, `menta`, `morango`, `ambar`, `oceano`, `noite`, `floresta`, `algodao`, `neo-claro`, `neo-escuro`, `classico`.
- `/aquecer on | off | status`: o aquecedor desta sessão.

## Limites

- Feito para o **app de desktop no Windows**. Abrir sessões por clique, a lista de arquivadas e o gerenciamento usam recursos do app de desktop; no terminal o painel mostra o básico.
- O painel lê os arquivos de conversa em `~/.claude/projects` e os registros de sessão do app. Nada sai do seu computador.
- O `CacheWarmer` gasta um pouco do seu uso a cada ping (um pedido curto que reaproveita o cache).
