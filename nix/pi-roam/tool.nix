# The tool `pnpm roam` runs (tools/roam/roam.sh), for one Roam.
{
  writeShellApplication,
  coreutils,
  gitMinimal,
  jq,
  typescript,
  pi-roam,
}:
writeShellApplication {
  name = "roam";
  runtimeInputs = [coreutils gitMinimal jq typescript];
  runtimeEnv.PI_ROAM = "${pi-roam}";
  text = builtins.readFile ../../tools/roam/roam.sh;
}
