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
          serve = pkgs.writeShellScript "TakeOff-dev-server" ''
            set -eu
            export HOST=127.0.0.1
            export DATA_DIR="''${XDG_STATE_HOME:-$HOME/.local/state}/TakeOff/dev"
            umask 077
            mkdir -p "$DATA_DIR"
            if [[ -z "''${OWNER_PASSWORD:-}" ]]; then
              file="$DATA_DIR/owner-password"
              if [[ ! -s "$file" ]]; then
                bun -e 'console.log(crypto.randomUUID())' > "$file"
              fi
              export OWNER_PASSWORD="$(<"$file")"
              echo "Local owner password file: $file"
            fi
            exec bun --watch server/index.ts --dev
          '';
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
              ++ lib.optionals stdenv.isLinux [ chromium ];
            env = [
              {
                name = "HOST";
                value = "127.0.0.1";
              }
              {
                name = "TRACKS_ENABLED";
                eval = "\${TRACKS_ENABLED:-false}";
              }
            ];
            commands = [
              {
                name = "dev";
                help = "Serve with hot reload and Infisical dev secrets when linked";
                command = ''
                  set -eu
                  cd "$PRJ_ROOT"
                  bun run build
                  if [[ -f .infisical.yaml || -f .infisical.json || -n "''${INFISICAL_PROJECT_ID:-}" ]]; then
                    exec infisical run --env=dev -- ${serve}
                  fi
                  exec ${serve}
                '';
              }
            ];
          };
        }
      );
    };
}
