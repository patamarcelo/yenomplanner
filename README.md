# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Babel](https://babeljs.io/) (or [oxc](https://oxc.rs) when used in [rolldown-vite](https://vite.dev/guide/rolldown)) for Fast Refresh
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/) for Fast Refresh

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.

## Cache local do Yenom (PWA)

O Redux restaura um snapshot seletivo do IndexedDB antes de montar a interface.
O cache só é associado à credencial atual (hash SHA-256 do token, sem guardar
o token no IndexedDB), e só é gravado após um bootstrap completo. Dados da
sessão, lançamentos, contas/cartões, categorias, despesas e faturas são
revalidados em segundo plano na abertura, foco, retorno à tela e reconexão.
O snapshot tem validade máxima de sete dias desde o último bootstrap bem-sucedido.

- O cache não contém os estados de loading, erros, rascunhos, token, CPF,
  chave Pix, número de conta ou dados bancários detalhados. A edição/cópia
  dos dados bancários de contas correntes requer uma consulta real à API.
- O logout, troca de usuário e respostas de sessão expirada eliminam o cache
  anterior. Erros transitórios não encerram a sessão.
- Respostas GET iniciadas antes/durante gravações concorrentes não substituem
  dados confirmados; são descartadas e revalidadas. Lançamentos continuam
  dependendo da confirmação normal da API.
- A persistência é uma otimização, não substitui o backend. O navegador pode
  remover o armazenamento e, nesse caso, ocorre o carregamento inicial normal.
  Não existe fila de escrita offline nesta etapa nem service worker para abrir
  uma instalação inteiramente sem conexão. O histórico financeiro salvo
  no IndexedDB não é criptografado em repouso.

Testes de regressão (incluindo persistência, invalidação e concorrência):

```sh
node --test tests/*.test.js
npm run build
```
