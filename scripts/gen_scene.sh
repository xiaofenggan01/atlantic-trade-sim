#!/bin/zsh
# 用垫图方式生成一张场景图：参考图定风格，提示词只写新场景意图。
# 用法：zsh gen_scene.sh <参考图> <输出.png> <提示词文件> [miyang-xxx]
# 密钥也可以用环境变量 MIYANG_KEY 传。模型 miyang/image-hd，1536x1024，质量 high。
set -e
REF="$1"; OUT="$2"; PROMPT_FILE="$3"; KEY="${4:-$MIYANG_KEY}"
if [ -z "$KEY" ]; then echo '缺密钥：第 4 个参数或环境变量 MIYANG_KEY'; exit 1; fi
if [ ! -f "$REF" ]; then echo "参考图不存在：$REF"; exit 1; fi
if [ ! -f "$PROMPT_FILE" ]; then echo "提示词文件不存在：$PROMPT_FILE"; exit 1; fi
mkdir -p "$(dirname "$OUT")"
PROMPT=$(cat "$PROMPT_FILE")
url=$(curl -s --max-time 300 https://miyang.cn/api/v1/images/edits \
  -H "Authorization: Bearer $KEY" \
  -F "image=@$REF" \
  --form-string "model=miyang/image-hd" \
  --form-string "prompt=$PROMPT" \
  --form-string "size=1536x1024" \
  --form-string "quality=high" \
  --form-string "n=1" \
  | python3 -I -c 'import json,sys; d=json.load(sys.stdin); print(d.get("data",[{}])[0].get("url") or "ERR "+json.dumps(d, ensure_ascii=False)[:200])')
case "$url" in
  http*) curl -s --max-time 120 -o "$OUT" "$url" && echo "完成：$OUT";;
  *) echo "失败：$url"; exit 1;;
esac
