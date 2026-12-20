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

### Contrato em PDF

PDF também é aceito: o backend detecta, converte para Word (pdf2docx) e só
então procura os campos. A conversão mantém o texto, mas pode mexer na
formatação — no contrato da Hunter Douglas, 22 páginas viraram 38. Por isso a
tela mostra duas conferências antes de deixar criar o modelo:

- **Texto**: cada linha do PDF tem de estar no Word convertido (espaços não
  contam). Se faltar mais de 2%, o modelo não é criado; envie o Word.
- **Páginas**: quantas tem o PDF e quantas tem o Word convertido. Se mudou, a
  formatação mudou.

O operador baixa o Word convertido, confere e marca que conferiu — sem isso o
botão de criar fica travado. O PDF fica guardado como original; o modelo sai
do Word convertido. Tendo o Word da minuta, prefira ele: o modelo sai idêntico.
PDF digitalizado (imagem) não tem texto e é recusado.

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

### Formatos: CNPJ, CPF, CEP, telefone, e-mail

Campo de texto pode ter formato. No formulário ele ganha máscara enquanto se
digita e aviso de inválido ao sair do campo; ao gerar, o backend valida de novo
e grava no contrato já pontuado (`12345678909` vira `123.456.789-09`).

- **CPF e CNPJ conferem os dígitos verificadores.** O CNPJ aceita o formato
  alfanumérico emitido pela Receita desde 31/07/2026 (letras nas 12 primeiras
  posições; cada caractere vale o código ASCII menos 48 no módulo 11). Exemplo
  oficial válido: `12.ABC.345/01DE-35`.
- **De onde vem o formato:** CNPJ, CPF, CEP, telefone e e-mail detectados no
  contrato já vêm com ele. Trecho selecionado no texto ganha pelo valor
  (`48.775.191/0001-90` → CNPJ) ou pelo nome (`cpf_representante` → CPF). Em
  Word já marcado, vale o nome do marcador. Dá para trocar na tela.
- **RG fica sem máscara:** o formato muda de estado para estado.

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
| `PDF2DOCX_PYTHON` | Python com o pacote `pdf2docx`, para aceitar contrato base em PDF. Padrão: `python3` |

### PDF em produção

Duas peças fora do Node, nenhuma no ambiente padrão do Railway:

- **LibreOffice**: gera o PDF dos contratos e conta as páginas do Word
  convertido. Sem ele, o Word é gerado normalmente e o botão de PDF avisa.
- **Python + pdf2docx** (`pip install pdf2docx`): converte o contrato base em
  PDF. Sem ele, enviar PDF responde que a conversão não está instalada e pede
  o Word.

### Detalhes do LibreOffice

A conversão para PDF usa o LibreOffice, que **não vem no ambiente padrão do
Railway**. Sem ele, o Word é gerado normalmente e o botão de PDF responde que o
LibreOffice não está instalado. Para ligar, inclua o pacote na build do backend
(por exemplo, `libreoffice` em `nixPkgs` num `nixpacks.toml`, ou um Dockerfile com
`apt-get install -y libreoffice-writer`). A imagem cresce algumas centenas de MB.

## Limites

- Arquivo de até 10 MB (o JSON da API aceita até 15 MB por causa do base64).
- Lista dentro de lista não é suportada.
- Os arquivos ficam no Postgres (`bytea`). Não há sincronização com o Google Drive.
