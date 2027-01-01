#!/bin/sh
# Cargo mixes the name of the computer's platform into the names of symbols, and their order in the
# file follows. This names each crate after itself, so that macOS and Linux build the same
# WebAssembly. `tools/build-native.ts` uses it, and other builds do not.
rustc="$1"
shift
name=crate
previous=
for argument in "$@"; do
  [ "$previous" = --crate-name ] && name="$argument"
  previous="$argument"
done
for argument in "$@"; do
  shift
  case "$argument" in
    metadata=*) argument="metadata=aeontune-$name" ;;
  esac
  set -- "$@" "$argument"
done
# macOS takes this away from everything that a shell starts, and the linker needs it.
DYLD_FALLBACK_LIBRARY_PATH="$("$rustc" --print sysroot)/lib"
export DYLD_FALLBACK_LIBRARY_PATH
exec "$rustc" "$@"
