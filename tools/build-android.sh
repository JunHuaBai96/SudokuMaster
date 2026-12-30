#!/usr/bin/env bash
# SudokuMaster Android APK 构建脚本（不依赖 Gradle / Android Studio）
# 依赖：JDK 17+ 与 Android SDK（platforms/android-35、build-tools/35.0.0）
#   - 本地 Windows：默认使用 ../toolchain 下的 JDK 21 与 SDK
#   - CI / Linux：使用环境变量 JAVA_HOME 与 ANDROID_SDK_ROOT（或 ANDROID_HOME）指向的 SDK
# 用法：bash tools/build-android.sh
#
# 说明：工作目录含中文时 Windows 版 aapt2 会无法读取输入，因此所有编译中间产物与输入副本
#       都放在纯 ASCII 暂存目录（Windows 默认 C:/SudokuBuild/sudoku-android，
#       其他系统默认 /tmp/sudoku-android，可用 ANDROID_BUILD_STAGE 覆盖）。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TC="${ANDROID_TOOLCHAIN:-$ROOT/../toolchain}"

case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*|Windows_NT) OS=windows ;;
  Darwin*) OS=mac ;;
  *) OS=linux ;;
esac
if [ "$OS" = "windows" ]; then EXE=".exe"; else EXE=""; fi

cd "$ROOT"

# JDK：优先 toolchain 内置，其次 JAVA_HOME，最后 PATH
if [ -x "$TC/jdk-21.0.13.1+2/bin/javac$EXE" ]; then
  JDK="$TC/jdk-21.0.13.1+2"
elif [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/javac$EXE" ]; then
  JDK="$JAVA_HOME"
else
  JDK=""
fi
if [ -n "$JDK" ]; then
  if [ "$OS" = "windows" ]; then export JAVA_HOME="$(cygpath -w "$JDK")"; else export JAVA_HOME="$JDK"; fi
  export PATH="$JDK/bin:$PATH"
  JAVAC="$JDK/bin/javac$EXE"
else
  JAVAC="javac"
fi

# Android SDK
SDK="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-$TC/sdk}}"
APP="android/app/src/main"
KEYDIR="android/keystore"
PROPS="$KEYDIR/keystore.properties"

read_json() {
  python -c "import json,sys; print(json.load(open(sys.argv[1], encoding='utf-8'))[sys.argv[2]])" "android/app/build.json" "$1"
}
VERSION_NAME="$(read_json versionName)"
VERSION_CODE="$(read_json versionCode)"
MIN_SDK="$(read_json minSdk)"
TARGET_SDK="$(read_json targetSdk)"
BT_VERSION="$(read_json buildTools)"

BT="$SDK/build-tools/$BT_VERSION"
PLATFORM="$SDK/platforms/android-$TARGET_SDK/android.jar"

for f in "$BT/aapt2$EXE" "$BT/zipalign$EXE" "$BT/core-lambda-stubs.jar" "$PLATFORM"; do
  [ -f "$f" ] || { echo "缺少构建组件: $f" >&2; exit 1; }
done
[ -x "$BT/d8$EXE" ] || [ -f "$BT/d8.bat" ] || { echo "缺少 d8" >&2; exit 1; }
[ -x "$BT/apksigner$EXE" ] || [ -f "$BT/apksigner.bat" ] || { echo "缺少 apksigner" >&2; exit 1; }

if [ "$OS" = "windows" ]; then
  STAGE_W="${ANDROID_BUILD_STAGE:-C:/SudokuBuild/sudoku-android}"
  STAGE="/$(echo "$STAGE_W" | sed 's#^\([A-Za-z]\):#\L\1#; s#\\#/#g')"
  PLATFORM_W="$(cygpath -m "$PLATFORM")"
  BT_TOOL="$(cygpath -m "$BT")"
  CP_SEP=";"
  D8="$BT_TOOL/d8.bat"
  APKSIGNER="$BT_TOOL/apksigner.bat"
  AAPT2="$BT_TOOL/aapt2.exe"
  ZIPALIGN="$BT_TOOL/zipalign.exe"
else
  STAGE_W="${ANDROID_BUILD_STAGE:-/tmp/sudoku-android}"
  STAGE="$STAGE_W"
  PLATFORM_W="$PLATFORM"
  CP_SEP=":"
  D8="$BT/d8"
  APKSIGNER="$BT/apksigner"
  AAPT2="$BT/aapt2"
  ZIPALIGN="$BT/zipalign"
fi

echo "==> 1/6 准备构建暂存目录并同步网页资源"
rm -rf "$STAGE"
mkdir -p "$STAGE/gen" "$STAGE/classes" "$STAGE/dex" "$STAGE/assets"
cp "$PLATFORM" "$STAGE/android.jar"
cp "$BT/core-lambda-stubs.jar" "$STAGE/core-lambda-stubs.jar"
cp -r "$APP/res" "$STAGE/res"
cp "$APP/AndroidManifest.xml" "$STAGE/AndroidManifest.xml"
cp -r "$APP/java" "$STAGE/java"
cp index.html "$STAGE/assets/index.html"
cp -r css "$STAGE/assets/css"
cp -r js "$STAGE/assets/js"
cp -r assets "$STAGE/assets/assets"
echo "    网页资源 $(find "$STAGE/assets" -type f | wc -l) 个文件，暂存于 $STAGE_W"

echo "==> 2/6 aapt2 编译资源"
"$AAPT2" compile --dir "$STAGE_W/res" -o "$STAGE_W/res.zip"

echo "==> 3/6 aapt2 链接清单与资源"
"$AAPT2" link \
  -o "$STAGE_W/base.apk" \
  -I "$STAGE_W/android.jar" \
  --manifest "$STAGE_W/AndroidManifest.xml" \
  -R "$STAGE_W/res.zip" \
  -A "$STAGE_W/assets" \
  --java "$STAGE_W/gen" \
  --min-sdk-version "$MIN_SDK" \
  --target-sdk-version "$TARGET_SDK" \
  --version-code "$VERSION_CODE" \
  --version-name "$VERSION_NAME" \
  --auto-add-overlay

echo "==> 4/6 javac 编译 Java 源码"
( cd "$STAGE" && find gen java -name '*.java' > sources.txt )
( cd "$STAGE" && "$JAVAC" -encoding UTF-8 -source 8 -target 8 -Xlint:-options \
    -bootclasspath android.jar -classpath "android.jar${CP_SEP}core-lambda-stubs.jar" \
    -d classes "@sources.txt" )

echo "==> 5/6 d8 生成 dex 并打包、对齐"
( cd "$STAGE" && find classes -name '*.class' > classes.txt )
( cd "$STAGE" && "$D8" --release --min-api "$MIN_SDK" --lib android.jar --output dex @"classes.txt" >/dev/null )
python - "$STAGE/base.apk" "$STAGE/dex/classes.dex" <<'PY'
import sys, zipfile
apk, dex = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk, 'a', zipfile.ZIP_DEFLATED) as z:
    z.write(dex, 'classes.dex')
PY
"$ZIPALIGN" -f -p 4 "$STAGE_W/base.apk" "$STAGE_W/aligned.apk"

echo "==> 6/6 签名 APK"
[ -f "$PROPS" ] || { echo "缺少签名配置: $PROPS" >&2; exit 1; }
prop() { grep -E "^$1=" "$PROPS" | head -1 | cut -d= -f2- | tr -d '\r'; }
KS_SRC="$KEYDIR/$(prop storeFile)"
KS_PASS="$(prop storePassword)"
KS_ALIAS="$(prop keyAlias)"
KEY_PASS="$(prop keyPassword)"
[ -f "$KS_SRC" ] || { echo "缺少签名密钥库: $KS_SRC" >&2; exit 1; }
cp "$KS_SRC" "$STAGE/keystore.jks"

"$APKSIGNER" sign \
  --ks "$STAGE_W/keystore.jks" \
  --ks-key-alias "$KS_ALIAS" \
  --ks-pass "pass:$KS_PASS" \
  --key-pass "pass:$KEY_PASS" \
  --out "$STAGE_W/signed.apk" \
  "$STAGE_W/aligned.apk"

mkdir -p dist
OUT="dist/SudokuMaster-${VERSION_NAME}-android.apk"
rm -f "$OUT"
cp "$STAGE/signed.apk" "$OUT"

echo "==> 校验"
"$APKSIGNER" verify --verbose --print-certs "$STAGE_W/signed.apk" | sed -n '1,10p'
"$AAPT2" dump badging "$STAGE_W/signed.apk" | grep -E "^(package|sdkVersion|targetSdkVersion|application-label:|launchable-activity|native-code)" || true
ls -l "$OUT"
