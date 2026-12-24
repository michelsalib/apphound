// Shell completion. The scripts are thin: on every <Tab> they call
// `apphound __complete <words...>`, so the program names are always the ones in PATH now.

export const COMMANDS: Record<string, string> = {
  completion: "print a shell completion script",
  upgrade: "update apphound to the latest release",
};

const FLAGS: Record<string, string> = {
  "--json": "machine-readable output",
  "--help": "show help",
  "--version": "show the version",
};

export const SHELLS = ["bash", "zsh", "fish", "powershell"] as const;
export type CompletionShell = (typeof SHELLS)[number];

/**
 * Candidates for the last word of `words` (the words after `apphound`, the last one being typed),
 * as `name` or `name<TAB>description`. `programs` lists the names in PATH, read only when needed.
 */
export function complete(
  words: string[],
  programs: () => string[],
  opts: { ignoreCase?: boolean } = {},
): string[] {
  const norm = (s: string) => (opts.ignoreCase ? s.toLowerCase() : s);
  const cur = words.at(-1) ?? "";
  const before = words.slice(0, -1);
  const literal = before.includes("--");
  const positionals = before.filter((w) => w === "--" || !w.startsWith("-"));
  const args = positionals.filter((w) => w !== "--");

  let candidates: [string, string?][] = [];
  if (cur.startsWith("-") && !literal) candidates = Object.entries(FLAGS);
  else if (args.length === 0)
    candidates = [
      ...(literal ? [] : Object.entries(COMMANDS)),
      ...programs().map((n): [string] => [n]),
    ];
  else if (args.length === 1 && args[0] === "completion" && !literal)
    candidates = SHELLS.map((s) => [s]);

  return candidates
    .filter(([name]) => norm(name).startsWith(norm(cur)))
    .map(([name, desc]) => (desc ? `${name}\t${desc}` : name));
}

export function completionScript(shell: CompletionShell): string {
  switch (shell) {
    case "bash":
      return `# apphound completion for bash. Add to ~/.bashrc:  eval "$(apphound completion bash)"
_apphound() {
    # a loop, not "\${COMP_WORDS[@]:1:COMP_CWORD}": macOS's bash 3.2 joins that slice into one word
    local i args=()
    for ((i = 1; i <= COMP_CWORD; i++)); do args+=("\${COMP_WORDS[i]}"); done
    local IFS=$'\\n'
    COMPREPLY=($(apphound __complete "\${args[@]}" 2>/dev/null | cut -f1))
}
complete -F _apphound apphound
`;
    case "zsh":
      return `# apphound completion for zsh. Add to ~/.zshrc (after compinit):  eval "$(apphound completion zsh)"
_apphound() {
    local -a lines candidates
    local line name
    lines=("\${(@f)$(apphound __complete "\${(@)words[2,CURRENT]}" 2>/dev/null)}")
    for line in $lines; do
        [[ -n $line ]] || continue
        name=\${\${line%%$'\\t'*}//:/\\\\:}
        if [[ $line == *$'\\t'* ]]; then candidates+=("$name:\${line#*$'\\t'}"); else candidates+=("$name"); fi
    done
    (( \${#candidates} )) && _describe apphound candidates
}
compdef _apphound apphound
`;
    case "fish":
      return `# apphound completion for fish. Save as ~/.config/fish/completions/apphound.fish:
#   apphound completion fish > ~/.config/fish/completions/apphound.fish
complete -c apphound -f -a '(apphound __complete (commandline -opc)[2..-1] (commandline -ct) 2>/dev/null)'
`;
    // Windows PowerShell drops empty arguments to programs, so the word being typed
    // goes first, behind a "_" that keeps it from being empty
    case "powershell":
      return `# apphound completion for PowerShell. Save it next to your profile, and load it from there:
#   apphound completion powershell > "$(Split-Path $PROFILE)\\apphound.ps1"
#   Add-Content $PROFILE '. "$PSScriptRoot\\apphound.ps1"'
Register-ArgumentCompleter -Native -CommandName apphound -ScriptBlock {
    param($wordToComplete, $commandAst, $cursorPosition)
    $before = @($commandAst.CommandElements | Select-Object -Skip 1 |
        Where-Object { $_.Extent.EndOffset -lt $cursorPosition } |
        ForEach-Object { $_.Extent.Text })
    apphound __complete-powershell "_$wordToComplete" @before 2>$null | ForEach-Object {
        $name, $desc = $_ -split "\`t", 2
        [System.Management.Automation.CompletionResult]::new($name, $name, 'ParameterValue', $(if ($desc) { $desc } else { $name }))
    }
}
`;
  }
}
