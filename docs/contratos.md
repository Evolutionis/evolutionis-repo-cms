# Contratos — modelos em branco e contratos gerados

Aba **Contratos** do painel. Transforma um contrato já assinado em um **modelo em
branco** e gera contratos novos a partir dele, em Word e PDF.

- Código do backend: `backend/src/contratos/`
- Telas: `admin/src/components/contratos/`
- Teste do motor (sem banco nem rede): `backend/test/contratos.test.ts`

## Como funciona

1. **Serviço** é a "pasta": *Limpeza, Asseio, Conservação e Copa*, *Jardinagem*…
2. **Adicionar contrato base**: o operador envia um contrato em Word (`.docx`).
   O sistema acha os valores que costumam mudar (CNPJ, CPF, RG, CEP, e-mail,
   datas, valores em R$, números com extenso) e o operador marca quais viram
   campo, dando um nome a cada um. O que a detecção não acha (nome do cliente,
   representante, endereço, "janeiro/2024") o operador **seleciona no texto do
   contrato**, que aparece na própria tela, e dá um nome. Também dá para colar o
   texto exato na lista de campos adicionados.
   - O que já vai virar campo fica destacado em amarelo.
   - Selecionar um valor que a detecção achou só o marca na lista.
   - Se um trecho selecionado contém outro campo (o endereço inteiro com o CEP
     dentro), o trecho maior ganha e o menor sai da lista de campos.
3. O **original é guardado sem alteração**. O modelo é uma cópia em que cada
   valor marcado vira um `{{marcador}}`. Subir outro contrato para o mesmo
   serviço cria a versão seguinte do modelo; contratos já gerados não mudam.
4. **Novo contrato**: o formulário sai dos campos do modelo. Valor por extenso,
   totais e nomes em maiúsculas são calculados — nunca digitados.
5. O Word gerado fica no banco. O PDF é convertido na hora do download.

PDF não é aceito como contrato base: não dá para transformá-lo em modelo
editável sem perder a formatação. Se só existir o PDF, abra no Word, salve como
`.docx`, confira e envie.

## Marcadores

O modelo usa a sintaxe do [docxtemplater](https://docxtemplater.com) com chaves
duplas. Dá para editar o modelo em branco no Word e subir de novo: se o arquivo já
tem `{{ }}`, os campos saem dos próprios marcadores.

| No Word | O que sai |
|---|---|
| `{{razao_social}}` | o texto digitado |
| `{{razao_social_maiusculo}}` | o mesmo texto em MAIÚSCULAS |
| `{{valor_mensal}}` | `35.122,32` |
| `{{valor_mensal_extenso}}` / `{{valor_mensal_Extenso}}` | `trinta e cinco mil … centavos` / `Trinta e cinco mil …` |
| `{{vigencia_meses}}` + `{{vigencia_meses_extenso}}` | `12` e `doze` |
| `{{inicio}}` / `{{inicio_extenso}}` | `01/12/2026` / `01 de dezembro de 2026` |

O tipo de cada campo é deduzido pelo nome e pode ser ajustado na tela:
`valor_*`, `preco`, `total` → valor em R$; `data_*`, `inicio`, `vencimento` → data;
`*_meses`, `dias`, `quantidade` → número; o resto → texto.

### Listas (uma linha por unidade)

Na marcação pela tela, cada valor vira um campo só. Para um contrato com número
variável de itens, marque o Word à mão com um laço — cada marcador de abertura e
fechamento sozinho no próprio parágrafo:

```
{{#unidades}}
Unidade {{_n}} – {{nome}} – CNPJ {{cnpj}}: R$ {{valor}} ({{valor_extenso}})
{{/unidades}}
VALOR MENSAL: R$ {{unidades_total_valor}} ({{unidades_total_valor_Extenso}})
CNPJ: {{unidades_cnpj_juntos}}
```

Dentro do laço: `{{_n}}` (1, 2, 3…), `{{_primeiro}}`, `{{_ultimo}}`. Fora dele:
`{{<lista>_total_<campo>}}` (soma dos valores em R$, com `_extenso`/`_Extenso`)
e `{{<lista>_<campo>_juntos}}` (os valores separados por ` | `).

## Configuração (backend/.env)

| Variável | Para quê |
|---|---|
| `CONTRATOS_VALORES_FIXOS` | Valores que nunca são campo — os dados da própria Evolutionis. Separados por vírgula; aparecem desmarcados na tela. Ex.: `05.361.984/0001-50` |
| `LIBREOFFICE_BIN` | Caminho do LibreOffice para gerar PDF. Padrão: `soffice` |

### PDF em produção

A conversão para PDF usa o LibreOffice, que **não vem no ambiente padrão do
Railway**. Sem ele, o Word é gerado normalmente e o botão de PDF responde que o
LibreOffice não está instalado. Para ligar, inclua o pacote na build do backend
(por exemplo, `libreoffice` em `nixPkgs` num `nixpacks.toml`, ou um Dockerfile com
`apt-get install -y libreoffice-writer`). A imagem cresce algumas centenas de MB.

## Limites

- Arquivo de até 10 MB (o JSON da API aceita até 15 MB por causa do base64).
- Lista dentro de lista não é suportada.
- Os arquivos ficam no Postgres (`bytea`). Não há sincronização com o Google Drive.
