<h1 align="center">Praxis</h1>

<p align="center"><em>/ˈpræk.sɪs/</em></p>

<div align="center">

[![CI](https://github.com/onekyuu/praxis/actions/workflows/ci.yml/badge.svg?branch=main&event=push)](https://github.com/onekyuu/praxis/actions/workflows/ci.yml)
[![codecov](https://codecov.io/github/onekyuu/praxis/graph/badge.svg?token=YG383ZZQT4)](https://codecov.io/github/onekyuu/praxis)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933?logo=nodedotjs&logoColor=white)](#手動インストール)
[![License MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[English](README.md) · [简体中文](README.zh-CN.md) · **日本語**

</div>

Praxis は、Codex、Claude Code、Pi がプロジェクトの規約に沿ってコードを実装し、レビューするためのプラグインです。実装時には、変更対象のモジュールに適用される規約と既存の実装例を参照します。レビュー時には、差分を規約と照らし合わせ、指摘した箇所が保守にどう影響するかを説明します。

> [!IMPORTANT]
> **Codex で通常のコーディング依頼に対するリマインダーを有効にするには、インストール後に Praxis のフックを手動で信頼する必要があります。**
> Codex アプリの設定で **Hooks** を開くか、Codex CLI で `/hooks` と入力します。Praxis の `UserPromptSubmit` フックを選び、内容を確認して信頼を許可してください。
>
> プロジェクトのディレクトリで `praxis status --client codex --lang ja` を実行し、「フックの信頼・ポリシー」が「利用可能」と表示されたら、新しいセッションを開始します。アップグレード後に再び「信頼待ち」と表示された場合は、フックの内容を確認してもう一度許可してください。

## AI にインストールを依頼する

ローカルのターミナルを操作できる AI に、次の文を渡してください。`<クライアント>` は `Codex`、`Claude Code`、`Pi` のいずれか に置き換えます。

> 英語のインストールガイド https://github.com/onekyuu/praxis/blob/main/docs/install.md に従って Praxis をインストールし、`<クライアント>` でプラグインが有効になっていることを確認してください。Codex の場合は、フックを手動で信頼する操作が残っているかも教えてください。

## 手動インストール

Node.js 24 以降と npm に加えて、利用するクライアントの CLI を用意してください。

- **Codex** — `codex plugin` でプラグインのインストール、一覧表示、削除ができる Codex CLI 0.163.0 以降を推奨します。
- **Claude Code** — ユーザー単位のプラグインに対応した Claude Code 2.1.332 以降を推奨します。
- **Pi** — Pi 1.7.0 で確認済みです。インストール後に `/reload` し、`/skill:source-guidance` または `/skill:source-review` を入力します。

まず、両クライアントで共通の Praxis CLI を一度だけインストールします。

```sh
npm install --global @onekyuu/praxis
```

利用するクライアントごとにインストールコマンドを実行し、表示された変更内容を確認してから、状態を確認します。

| クライアント | プラグインのインストール              | 状態の確認                           |
| ------------ | ------------------------------------- | ------------------------------------ |
| Codex        | `praxis install --client codex`       | `praxis status --client codex`       |
| Claude Code  | `praxis install --client claude-code` | `praxis status --client claude-code` |
| Pi           | `praxis install --client pi`          | `praxis status --client pi`          |

プラグインが有効になると、新しいセッションでどちらのスキルも直接呼び出せます。通常の依頼で自動リマインダーを受け取るには、Codex では上記のフックの信頼設定を済ませてください。Claude Code では、セッションでプラグインのフックの実行が許可されていることを確認してください。[インストールガイド（英語）](docs/install.md)

## レビューを試す

未コミットの変更があるプロジェクトを Codex または Claude Code で開き、次のように依頼します。

> 作業ツリーの差分をレビューして、結果だけを報告してください。各指摘について、該当箇所と、どのような条件で問題になるかを示してください。

スキルを直接指定する場合は、Codex の入力欄で `$` と入力して `praxis:source-review` を選びます。Claude Code では `/praxis:source-review` と入力します。

| スキル            | 依頼例                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `source-guidance` | このコンポーネントを変更する前に、このディレクトリに適用される規約と、再利用できるデータモデリングの例を調べてください。 |
| `source-review`   | 提出予定のソースコードの変更をレビューし、各指摘の根拠となる規約と保守への影響を示してください。                         |

## よく使うコマンド

以下は Codex の例です。Claude Code では `--client codex` を `--client claude-code` に置き換えてください。Pi では `--client pi` を指定します。アップグレード時に各クライアントを指定して `upgrade` を一度ずつ実行します。

| コマンド                          | 用途                                                                    |
| --------------------------------- | ----------------------------------------------------------------------- |
| `praxis status --client codex`    | インストール済みのプラグインのバージョンと Codex での状態を確認します。 |
| `praxis upgrade --client codex`   | 共通 CLI を更新し、インストール済みの Codex プラグインを同期します。    |
| `praxis uninstall --client codex` | Codex からプラグインを削除します。                                      |
| `praxis --help`                   | コマンドとオプションを表示します。                                      |

プラグインを置き換えたり削除したりすると、インストール時に生成されたディレクトリ内の手動変更も消えます。独自のファイルはそのディレクトリの外に保存してください。

[使い方（英語）](docs/usage.md) · [ソースコードの比較実験](experiments/README.ja.md) · [開発に参加する（英語）](docs/contributing.md) · [変更履歴（中国語）](CHANGELOG.md) · [MIT ライセンス](LICENSE)
