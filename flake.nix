{
  description = "TakeOff development environment";

  inputs = {
    nixpkgs.url = "nixpkgs";
    devshell = {
      url = "github:numtide/devshell";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    { nixpkgs, devshell, ... }:
    let
      systems = [
        "aarch64-darwin"
        "aarch64-linux"
        "x86_64-linux"
      ];
    in
    {
      devShells = nixpkgs.lib.genAttrs systems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
        in
        {
          default = devshell.legacyPackages.${system}.mkShell {
            devshell.name = "TakeOff";
            devshell.packages =
              with pkgs;
              [
                bun
                nodejs_24
                infisical
                sqlite
                typescript-language-server
                nixfmt
              ]
              ++ lib.optionals stdenv.hostPlatform.isLinux [ chromium ];
            env = [
              {
                name = "TRACKS_ENABLED";
                eval = "\${TRACKS_ENABLED:-false}";
              }
            ];
            commands = [
              {
                name = "dev";
                help = "Serve with hot reload and in-memory mock flights";
                command = ''
                  set -eu
                  cd "$PRJ_ROOT"
                  bun run build
                  exec bun --watch server/index.ts --dev
                '';
              }
            ];
          };
        }
      );
    };
}
