// Instalador visual do Pega Oferta + Postiz (Windows, sem dependencias).
// Verifica o que ja esta instalado, aponta o que falta ou esta desatualizado
// e instala/repara/atualiza tudo com um clique: Node.js, Git, Docker Desktop,
// dependencias do painel e do WhatsApp, build do painel e o Postiz local.
// Compilar: ver compilar.bat nesta pasta.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net.NetworkInformation;
using System.Windows.Forms;

namespace InstaladorPegaOferta
{
    internal class ItemCheck
    {
        public string Nome;
        public string Status; // OK | Falta | Atualizar | Parado | Em uso | Info
        public string Detalhe;
        public ItemCheck(string nome, string status, string detalhe)
        {
            Nome = nome; Status = status; Detalhe = detalhe;
        }
    }

    internal static class Sistema
    {
        public static string Raiz()
        {
            string dir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            string cwd = Directory.GetCurrentDirectory();
            string[] candidatos = new string[]
            {
                dir,
                Path.Combine(dir, "pega-oferta"),
                cwd,
                Path.Combine(cwd, "pega-oferta")
            };
            foreach (string c in candidatos)
                if (File.Exists(Path.Combine(c, "package.json"))) return c;
            return dir;
        }

        public static string PastaDoExe()
        {
            return AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        }

        public static string PathCompleto()
        {
            string maq = "", usu = "";
            try
            {
                object m = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Session Manager\Environment").GetValue("PATH");
                if (m != null) maq = m.ToString();
                object u = Microsoft.Win32.Registry.CurrentUser.OpenSubKey("Environment").GetValue("PATH");
                if (u != null) usu = u.ToString();
            }
            catch { }
            string atual = Environment.GetEnvironmentVariable("PATH") ?? "";
            return maq + ";" + usu + ";" + atual;
        }

        public static bool Rodar(string exe, string args, string workdir, Action<string> log, out string saida, out int codigo, int timeoutSeg)
        {
            saida = "";
            codigo = -1;
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = exe;
                psi.Arguments = args;
                psi.WorkingDirectory = workdir;
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;
                psi.EnvironmentVariables["PATH"] = PathCompleto();
                Process p = new Process();
                p.StartInfo = psi;
                System.Text.StringBuilder sb = new System.Text.StringBuilder();
                p.OutputDataReceived += delegate(object s, DataReceivedEventArgs e)
                {
                    if (e.Data != null) { lock (sb) sb.AppendLine(e.Data); if (log != null) log(e.Data); }
                };
                p.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e)
                {
                    if (e.Data != null) { lock (sb) sb.AppendLine(e.Data); if (log != null) log(e.Data); }
                };
                p.Start();
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
                if (timeoutSeg > 0)
                {
                    if (!p.WaitForExit(timeoutSeg * 1000))
                    {
                        try { p.Kill(); } catch { }
                        if (log != null) log("[tempo esgotado] " + exe + " " + args);
                        saida = sb.ToString();
                        return false;
                    }
                }
                else p.WaitForExit();
                codigo = p.ExitCode;
                saida = sb.ToString();
                return codigo == 0;
            }
            catch (Exception ex)
            {
                if (log != null) log("[erro ao executar] " + exe + ": " + ex.Message);
                return false;
            }
        }

        public static string OndeEsta(string nome)
        {
            string saida; int cod;
            if (Rodar("cmd.exe", "/c where " + nome + " 2>nul", Raiz(), null, out saida, out cod, 15) && saida.Trim().Length > 0)
                return saida.Trim().Split('\n')[0].Trim();
            return null;
        }

        // "v22.14.0" -> 22.14 ; null se nao deu para ler
        public static double VersaoNode()
        {
            string saida; int cod;
            if (!Rodar("node", "-v", Raiz(), null, out saida, out cod, 15)) { /* node pode existir e sair 0 */ }
            saida = (saida ?? "").Trim().TrimStart('v');
            double v;
            // compara como 22.5: usa major.minor como decimal textual
            string[] partes = saida.Split('.');
            if (partes.Length >= 2 && double.TryParse(partes[0] + "." + partes[1], System.Globalization.NumberStyles.Any, System.Globalization.CultureInfo.InvariantCulture, out v)) return v;
            return -1;
        }

        public static bool PortaEmUso(int porta)
        {
            try
            {
                foreach (System.Net.IPEndPoint ep in IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners())
                    if (ep.Port == porta) return true;
            }
            catch { }
            return false;
        }

        public static DateTime MaisNovoEm(string caminho)
        {
            DateTime mais = DateTime.MinValue;
            try
            {
                if (File.Exists(caminho)) return File.GetLastWriteTime(caminho);
                if (!Directory.Exists(caminho)) return mais;
                foreach (string f in Directory.GetFiles(caminho, "*", SearchOption.AllDirectories))
                {
                    DateTime t = File.GetLastWriteTime(f);
                    if (t > mais) mais = t;
                }
            }
            catch { }
            return mais;
        }

        public static bool ExisteNavegador()
        {
            string[] bases = new string[]
            {
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                Environment.GetEnvironmentVariable("ProgramFiles(x86)"),
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
            };
            string[] rel = new string[] { @"Google\Chrome\Application\chrome.exe", @"Microsoft\Edge\Application\msedge.exe" };
            foreach (string b in bases)
            {
                if (string.IsNullOrEmpty(b)) continue;
                foreach (string r in rel) if (File.Exists(Path.Combine(b, r))) return true;
            }
            return OndeEsta("chrome.exe") != null || OndeEsta("msedge.exe") != null;
        }

        public static bool DockerNoAr(Action<string> log)
        {
            string saida; int cod;
            return Rodar("docker", "info --format {{.ServerVersion}}", Raiz(), log, out saida, out cod, 30) && cod == 0;
        }

        public static bool Winget()
        {
            string local = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Microsoft\WindowsApps\winget.exe");
            return File.Exists(local) || OndeEsta("winget.exe") != null;
        }

        private static string LerRecurso(string nome)
        {
            try
            {
                System.Reflection.Assembly asm = System.Reflection.Assembly.GetExecutingAssembly();
                using (Stream s = asm.GetManifestResourceStream(nome))
                {
                    if (s == null) return null;
                    using (StreamReader r = new StreamReader(s, System.Text.Encoding.UTF8))
                        return r.ReadToEnd();
                }
            }
            catch { return null; }
        }

        private static string SegredoAleatorio(int bytes, bool alfanumerico)
        {
            byte[] b = new byte[bytes];
            using (System.Security.Cryptography.RandomNumberGenerator rng = System.Security.Cryptography.RandomNumberGenerator.Create())
                rng.GetBytes(b);
            string s = Convert.ToBase64String(b);
            if (!alfanumerico) return s;
            System.Text.StringBuilder sb = new System.Text.StringBuilder();
            foreach (char c in s) if (char.IsLetterOrDigit(c)) sb.Append(c);
            return sb.ToString();
        }

        // Escreve a pasta servicos/postiz a partir dos arquivos embutidos neste exe,
        // apenas quando faltam (nunca sobrescreve .env nem dados existentes).
        public static void PrepararPostiz(string raiz, Action<string> log)
        {
            string dir = Path.Combine(raiz, @"servicos\postiz");
            string[][] mapa = new string[][]
            {
                new string[] { "Postiz.docker-compose.yml", "docker-compose.yml" },
                new string[] { "Postiz.env.example", ".env.example" },
                new string[] { "Postiz.dynamicconfig.yaml", @"dynamicconfig\development-sql.yaml" },
                new string[] { "Postiz.README.md", "README.md" },
                new string[] { "Postiz.instalar.bat", "instalar.bat" },
            };
            foreach (string[] par in mapa)
            {
                string destino = Path.Combine(dir, par[1]);
                if (File.Exists(destino)) { if (log != null) log("Postiz: " + par[1] + " ja existe. Mantendo."); continue; }
                string conteudo = LerRecurso(par[0]);
                if (conteudo == null) { if (log != null) log("[!] Recurso nao embutido neste exe: " + par[0]); continue; }
                try
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(destino));
                    File.WriteAllText(destino, conteudo, new System.Text.UTF8Encoding(false));
                    if (log != null) log("Postiz: criado " + par[1]);
                }
                catch (Exception ex) { if (log != null) log("[!] Postiz " + par[1] + ": " + ex.Message); }
            }

            string envPath = Path.Combine(dir, ".env");
            if (File.Exists(envPath)) { if (log != null) log("Postiz: .env ja existe. Mantendo os segredos atuais."); return; }
            string modelo = LerRecurso("Postiz.env.example");
            if (modelo == null)
            {
                modelo = "JWT_SECRET=\"__GERAR_JWT_SECRET__\"\r\nPOSTIZ_DB_PASSWORD=\"__GERAR_DB_PASSWORD__\"\r\nENCRYPTION_KEY=\"__GERAR_ENCRYPTION_KEY__\"\r\n";
            }
            modelo = modelo.Replace("__GERAR_JWT_SECRET__", SegredoAleatorio(48, false));
            modelo = modelo.Replace("__GERAR_DB_PASSWORD__", SegredoAleatorio(24, true));
            modelo = modelo.Replace("__GERAR_ENCRYPTION_KEY__", SegredoAleatorio(32, false));
            try
            {
                Directory.CreateDirectory(dir);
                File.WriteAllText(envPath, modelo, new System.Text.UTF8Encoding(false));
                if (log != null) log("Postiz: .env criado com segredos novos desta maquina (guarde esta pasta, nao compartilhe).");
            }
            catch (Exception ex) { if (log != null) log("[!] Postiz .env: " + ex.Message); }
        }
    }

    internal static class Verificacao
    {
        public static List<ItemCheck> RodarTudo(Action<string> log)
        {
            string raiz = Sistema.Raiz();
            List<ItemCheck> itens = new List<ItemCheck>();
            if (log != null) log("Verificando " + raiz + " ...");

            // Codigo do projeto nesta pasta
            if (!File.Exists(Path.Combine(raiz, "package.json")))
                itens.Add(new ItemCheck("Codigo do Pega Oferta", "Falta", "nao baixado nesta pasta (o botao Instalar baixa do Git)"));

            // Node.js >= 22.5
            double nv = Sistema.VersaoNode();
            if (nv < 0) itens.Add(new ItemCheck("Node.js 22.5+", "Falta", "nao encontrado (instalar pelo botao abaixo)"));
            else if (nv >= 22.5) itens.Add(new ItemCheck("Node.js 22.5+", "OK", "versao " + nv.ToString(System.Globalization.CultureInfo.InvariantCulture)));
            else itens.Add(new ItemCheck("Node.js 22.5+", "Atualizar", "versao " + nv.ToString(System.Globalization.CultureInfo.InvariantCulture) + " (precisa 22.5+)"));

            // Git (opcional)
            string gs; int gc;
            bool gitOk = Sistema.Rodar("git", "--version", raiz, null, out gs, out gc, 15) && gc == 0;
            itens.Add(gitOk
                ? new ItemCheck("Git", "OK", (gs ?? "").Trim().Split('\n')[0].Trim())
                : new ItemCheck("Git (opcional)", "Falta", "usado para atualizar o codigo com git pull"));

            // Docker
            string ds; int dc;
            bool dockerCli = Sistema.Rodar("docker", "--version", raiz, null, out ds, out dc, 15) && dc == 0;
            if (!dockerCli) itens.Add(new ItemCheck("Docker Desktop", "Falta", "necessario para o Postiz local"));
            else if (!Sistema.DockerNoAr(null)) itens.Add(new ItemCheck("Docker Desktop", "Parado", "instalado, mas o motor nao responde (abrir o Docker Desktop)"));
            else itens.Add(new ItemCheck("Docker Desktop", "OK", (ds ?? "").Trim().Split('\n')[0].Trim()));

            // Navegador (fotos do ML)
            itens.Add(Sistema.ExisteNavegador()
                ? new ItemCheck("Chrome/Edge", "OK", "para ler fotos do Mercado Livre logado")
                : new ItemCheck("Chrome/Edge", "Falta", "sem ele a leitura do ML nao funciona"));

            // Dependencias do painel
            bool painelDeps = Directory.Exists(Path.Combine(raiz, @"node_modules\next"));
            itens.Add(painelDeps
                ? new ItemCheck("Dependencias do painel", "OK", "node_modules presente")
                : new ItemCheck("Dependencias do painel", "Falta", "rodar npm install na raiz"));

            // Build do painel
            string buildId = Path.Combine(raiz, @".next\BUILD_ID");
            if (!File.Exists(buildId)) itens.Add(new ItemCheck("Build do painel", "Falta", "ainda nao montado (npm run build)"));
            else
            {
                DateTime montado = File.GetLastWriteTime(buildId);
                DateTime fontes = Sistema.MaisNovoEm(Path.Combine(raiz, "src"));
                DateTime pkg = File.GetLastWriteTime(Path.Combine(raiz, "package.json"));
                if (fontes > montado || pkg > montado) itens.Add(new ItemCheck("Build do painel", "Atualizar", "codigo mudou depois do ultimo build"));
                else itens.Add(new ItemCheck("Build do painel", "OK", "montado e em dia"));
            }

            // WhatsApp
            bool zapDeps = Directory.Exists(Path.Combine(raiz, @"servicos\whatsapp\node_modules"));
            itens.Add(zapDeps
                ? new ItemCheck("Servico WhatsApp", "OK", "dependencias instaladas")
                : new ItemCheck("Servico WhatsApp", "Falta", "rodar npm install em servicos/whatsapp"));

            // Postiz
            string postizDir = Path.Combine(raiz, @"servicos\postiz");
            bool compose = File.Exists(Path.Combine(postizDir, "docker-compose.yml"));
            if (!compose) itens.Add(new ItemCheck("Postiz local", "Falta", "servicos/postiz nao encontrado nesta copia"));
            else
            {
                string ps; int pc;
                bool cli = Sistema.Rodar("docker", "--version", raiz, null, out ps, out pc, 15) && pc == 0;
                if (!cli) itens.Add(new ItemCheck("Postiz local", "Info", "arquivos prontos; sobe quando o Docker existir"));
                else if (!Sistema.DockerNoAr(null)) itens.Add(new ItemCheck("Postiz local", "Parado", "Docker parado: abra o Docker Desktop e rode Instalar/Reparar"));
                else
                {
                    string saida2; int cod2;
                    bool rodando = Sistema.Rodar("docker", "ps --filter name=pega-postiz --format {{.Names}}", postizDir, null, out saida2, out cod2, 30) && (saida2 ?? "").Contains("pega-postiz");
                    itens.Add(rodando
                        ? new ItemCheck("Postiz local", "OK", "containers no ar em http://localhost:4007")
                        : new ItemCheck("Postiz local", "Parado", "instalado, mas nao esta rodando (botao Instalar/Reparar sobe)"));
                }
            }

            // Portas
            string portas = "";
            foreach (int p in new int[] { 3000, 4320, 4007 })
                portas += p + (Sistema.PortaEmUso(p) ? ":em uso " : ":livre ");
            itens.Add(new ItemCheck("Portas 3000/4320/4007", "Info", portas.Trim()));

            if (log != null) log("Verificacao concluida: " + itens.Count + " itens.");
            return itens;
        }
    }

    internal class Janela : Form
    {
        private ListView lista;
        private TextBox logBox;
        private Button btnVerificar, btnInstalar, btnAbrirPainel, btnAbrirPostiz, btnDesinstalar;
        private CheckBox chkWinget, chkPullPostiz, chkGitPull;
        private TextBox txtRepo;
        private StatusStrip statusBar;
        private ToolStripStatusLabel statusLabel;
        private bool ocupado = false;

        public Janela()
        {
            Text = "Instalador — Pega Oferta + Postiz";
            Width = 940; Height = 660;
            StartPosition = FormStartPosition.CenterScreen;
            MinimumSize = new Size(720, 480);
            Font = new Font("Segoe UI", 9.5f);

            Panel topo = new Panel();
            topo.Dock = DockStyle.Top;
            topo.Height = 118;
            topo.BackColor = Color.FromArgb(24, 33, 29);

            Label titulo = new Label();
            titulo.Text = "Pega Oferta + Postiz — instalacao e atualizacao";
            titulo.ForeColor = Color.White;
            titulo.Font = new Font("Segoe UI", 16f, FontStyle.Bold);
            titulo.AutoSize = true;
            titulo.Location = new Point(16, 14);
            topo.Controls.Add(titulo);

            Label sub = new Label();
            sub.Text = "Verifica o que esta instalado, o que esta desatualizado e instala o que falta.";
            sub.ForeColor = Color.FromArgb(190, 205, 198);
            sub.AutoSize = true;
            sub.Location = new Point(18, 52);
            topo.Controls.Add(sub);

            Label raizLbl = new Label();
            raizLbl.Text = "Pasta do projeto: " + Sistema.Raiz();
            raizLbl.ForeColor = Color.FromArgb(150, 170, 162);
            raizLbl.AutoSize = true;
            raizLbl.Location = new Point(18, 78);
            topo.Controls.Add(raizLbl);
            Controls.Add(topo);

            lista = new ListView();
            lista.Dock = DockStyle.Top;
            lista.Height = 190;
            lista.View = View.Details;
            lista.FullRowSelect = true;
            lista.GridLines = true;
            lista.Columns.Add("Item", 220);
            lista.Columns.Add("Situacao", 95);
            lista.Columns.Add("Detalhe", 520);
            Controls.Add(lista);

            Panel acoes = new Panel();
            acoes.Dock = DockStyle.Top;
            acoes.Height = 128;
            acoes.Padding = new Padding(10, 8, 10, 4);

            btnVerificar = Botao("Verificar tudo", 0, 0);
            btnInstalar = Botao("Instalar / Reparar / Atualizar tudo", 130, 0);
            btnInstalar.BackColor = Color.FromArgb(20, 110, 60);
            btnInstalar.ForeColor = Color.White;
            btnAbrirPainel = Botao("Abrir Pega Oferta", 430, 0);
            btnAbrirPostiz = Botao("Abrir Postiz", 580, 0);
            btnDesinstalar = Botao("Desinstalar...", 740, 0);
            btnDesinstalar.Width = 140;
            acoes.Controls.Add(btnVerificar);
            acoes.Controls.Add(btnInstalar);
            acoes.Controls.Add(btnAbrirPainel);
            acoes.Controls.Add(btnAbrirPostiz);
            acoes.Controls.Add(btnDesinstalar);

            chkWinget = new CheckBox();
            chkWinget.Text = "Atualizar Node/Git/Docker via winget quando precisar";
            chkWinget.Checked = true;
            chkWinget.AutoSize = true;
            chkWinget.Location = new Point(12, 38);
            acoes.Controls.Add(chkWinget);

            chkPullPostiz = new CheckBox();
            chkPullPostiz.Text = "Baixar imagens novas do Postiz (docker compose pull)";
            chkPullPostiz.Checked = true;
            chkPullPostiz.AutoSize = true;
            chkPullPostiz.Location = new Point(12, 62);
            acoes.Controls.Add(chkPullPostiz);

            chkGitPull = new CheckBox();
            chkGitPull.Text = "Puxar codigo novo com git pull (se esta pasta for um repositorio)";
            chkGitPull.Checked = false;
            chkGitPull.AutoSize = true;
            chkGitPull.Location = new Point(420, 62);
            acoes.Controls.Add(chkGitPull);

            Label repoLbl = new Label();
            repoLbl.Text = "Repositorio do Pega Oferta (Git):";
            repoLbl.AutoSize = true;
            repoLbl.Location = new Point(12, 90);
            acoes.Controls.Add(repoLbl);

            txtRepo = new TextBox();
            txtRepo.Text = @"https://github.com/MaiconWesley/pega-oferta.git";
            txtRepo.Location = new Point(215, 86);
            txtRepo.Width = 660;
            acoes.Controls.Add(txtRepo);
            Controls.Add(acoes);

            logBox = new TextBox();
            logBox.Dock = DockStyle.Fill;
            logBox.Multiline = true;
            logBox.ScrollBars = ScrollBars.Vertical;
            logBox.ReadOnly = true;
            logBox.BackColor = Color.FromArgb(245, 247, 246);
            logBox.Font = new Font("Consolas", 9f);
            Controls.Add(logBox);

            statusBar = new StatusStrip();
            statusLabel = new ToolStripStatusLabel("Pronto.");
            statusBar.Items.Add(statusLabel);
            Controls.Add(statusBar);

            btnVerificar.Click += delegate { VerificarAsync(); };
            btnInstalar.Click += delegate { InstalarAsync(); };
            btnAbrirPainel.Click += delegate { AbrirPainel(); };
            btnAbrirPostiz.Click += delegate { AbrirUrl("http://localhost:4007"); };
            btnDesinstalar.Click += delegate { DesinstalarAsync(); };

            Shown += delegate { VerificarAsync(); };
        }

        private Button Botao(string texto, int x, int y)
        {
            Button b = new Button();
            b.Text = texto;
            b.AutoSize = false;
            b.Width = 150;
            b.Height = 30;
            b.Location = new Point(x + 10, y + 8);
            return b;
        }

        private void Log(string linha)
        {
            if (InvokeRequired) { Invoke(new Action<string>(Log), linha); return; }
            logBox.AppendText(linha + "\r\n");
            statusLabel.Text = linha.Length > 90 ? linha.Substring(0, 90) + "..." : linha;
        }

        private void DefinirOcupado(bool v)
        {
            ocupado = v;
            btnVerificar.Enabled = !v;
            btnInstalar.Enabled = !v;
            if (btnDesinstalar != null) btnDesinstalar.Enabled = !v;
            if (txtRepo != null) txtRepo.Enabled = !v;
            Cursor = v ? Cursors.WaitCursor : Cursors.Default;
            statusLabel.Text = v ? "Trabalhando... acompanhe o log." : "Pronto.";
        }

        private void Preencher(List<ItemCheck> itens)
        {
            if (InvokeRequired) { Invoke(new Action<List<ItemCheck>>(Preencher), itens); return; }
            lista.Items.Clear();
            foreach (ItemCheck i in itens)
            {
                ListViewItem li = new ListViewItem(new string[] { i.Nome, i.Status, i.Detalhe });
                if (i.Status == "OK") li.BackColor = Color.FromArgb(226, 243, 232);
                else if (i.Status == "Falta" || i.Status == "Atualizar") li.BackColor = Color.FromArgb(252, 236, 214);
                else if (i.Status == "Parado") li.BackColor = Color.FromArgb(238, 238, 238);
                lista.Items.Add(li);
            }
        }

        private void VerificarAsync()
        {
            if (ocupado) return;
            DefinirOcupado(true);
            System.Threading.Thread t = new System.Threading.Thread(delegate()
            {
                try { Preencher(Verificacao.RodarTudo(Log)); }
                catch (Exception ex) { Log("[erro] " + ex.Message); }
                DefinirOcupado(false);
            });
            t.IsBackground = true;
            t.Start();
        }

        private void InstalarAsync()
        {
            if (ocupado) return;
            DefinirOcupado(true);
            bool viaWinget = chkWinget.Checked;
            bool pullPostiz = chkPullPostiz.Checked;
            bool gitPull = chkGitPull.Checked;
            string repoUrl = txtRepo != null ? txtRepo.Text.Trim() : "";
            System.Threading.Thread t = new System.Threading.Thread(delegate()
            {
                try { InstalarTudo(viaWinget, pullPostiz, gitPull, repoUrl); }
                catch (Exception ex) { Log("[erro] " + ex.Message); }
                try { Preencher(Verificacao.RodarTudo(Log)); } catch { }
                DefinirOcupado(false);
                Log("Concluido. Se algo acima pedir reinicio (Docker/Node), reinicie e rode de novo.");
            });
            t.IsBackground = true;
            t.Start();
        }

        private bool WingetInstalar(string id, string rotulo)
        {
            if (!Sistema.Winget()) { Log("[!] winget nao encontrado; instale " + rotulo + " manualmente."); return false; }
            Log("Instalando/atualizando " + rotulo + " via winget (" + id + ") — pode demorar...");
            string saida; int cod;
            bool ok = Sistema.Rodar("winget", "install -e --id " + id + " --silent --accept-package-agreements --accept-source-agreements", Sistema.Raiz(), Log, out saida, out cod, 1800);
            Log(ok ? rotulo + " instalado/atualizado." : rotulo + ": winget terminou com codigo " + cod + " (confira no log acima).");
            return ok;
        }

        private bool GarantirGit(bool viaWinget)
        {
            string saida; int cod;
            if (Sistema.Rodar("git", "--version", Sistema.Raiz(), null, out saida, out cod, 15) && cod == 0) return true;
            if (viaWinget && WingetInstalar("Git.Git", "Git"))
                return Sistema.Rodar("git", "--version", Sistema.Raiz(), null, out saida, out cod, 15) && cod == 0;
            return false;
        }

        private void InstalarTudo(bool viaWinget, bool pullPostiz, bool gitPull, string repoUrl)
        {
            string raiz = Sistema.Raiz();
            string saida; int cod;

            Log("=== 0) Baixar o codigo do Git (se nao estiver nesta pasta) ===");
            if (!File.Exists(Path.Combine(raiz, "package.json")))
            {
                string url = (repoUrl ?? "").Replace("\"", "").Trim();
                if (url.Length == 0) url = @"https://github.com/matheusmongarde/pega-oferta.git";
                if (!GarantirGit(viaWinget))
                {
                    Log("[!] Sem Git nao da para baixar o projeto. Instale o Git (winget install Git.Git) e rode de novo.");
                    return;
                }
                string destino = Path.Combine(Sistema.PastaDoExe(), "pega-oferta");
                if (File.Exists(Path.Combine(destino, "package.json"))) { raiz = destino; Log("Projeto ja esta em " + destino + " (pasta acima)."); }
                else if (Directory.Exists(destino) && Directory.GetFileSystemEntries(destino).Length > 0)
                {
                    Log("[!] A pasta " + destino + " ja existe e nao e o projeto. Esvazie-a ou rode o instalador de outra pasta.");
                    return;
                }
                else
                {
                    Log("Baixando o Pega Oferta de " + url + " para " + destino + " (pode demorar)...");
                    bool okClone = Sistema.Rodar("git", "clone \"" + url + "\" \"" + destino + "\"", Sistema.PastaDoExe(), Log, out saida, out cod, 1800);
                    if (!okClone || !File.Exists(Path.Combine(destino, "package.json")))
                    {
                        Log("[!] Nao consegui baixar o projeto (codigo " + cod + "). Confira a URL do repositorio e sua internet.");
                        return;
                    }
                    raiz = destino;
                    Log("Projeto baixado para " + raiz + ".");
                }
            }
            else Log("Codigo ja esta nesta pasta (" + raiz + "). Nada para baixar.");

            Log("=== 1) Atualizacao do codigo (opcional) ===");
            if (gitPull && Directory.Exists(Path.Combine(raiz, ".git")))
            {
                Log("git pull --ff-only ...");
                Sistema.Rodar("git", "pull --ff-only", raiz, Log, out saida, out cod, 600);
            }
            else Log("git pull nao pedido ou esta pasta nao e um repositorio git. Pulando.");

            Log("=== 2) Node.js 22.5+ ===");
            double nv = Sistema.VersaoNode();
            if (nv >= 22.5) Log("Node OK: " + nv.ToString(System.Globalization.CultureInfo.InvariantCulture));
            else if (viaWinget)
            {
                if (nv < 0) WingetInstalar("OpenJS.NodeJS.LTS", "Node.js");
                else
                {
                    Log("Node desatualizado: tentando winget upgrade...");
                    bool up = Sistema.Rodar("winget", "upgrade -e --id OpenJS.NodeJS.LTS --silent --accept-package-agreements --accept-source-agreements", raiz, Log, out saida, out cod, 1800);
                    if (!up) WingetInstalar("OpenJS.NodeJS.LTS", "Node.js");
                }
                nv = Sistema.VersaoNode();
                Log(nv >= 22.5 ? "Node agora: " + nv.ToString(System.Globalization.CultureInfo.InvariantCulture) : "[!] Node continua abaixo do 22.5 — atualize em https://nodejs.org e rode de novo.");
            }
            else Log("[!] Node em " + nv + " — ative a opcao winget ou atualize em https://nodejs.org.");

            if (nv < 22.5) { Log("Sem Node compativel, as etapas de npm serao puladas."); }
            else
            {
                Log("=== 3) Dependencias do painel (npm install) ===");
                Sistema.Rodar("cmd.exe", "/c npm install", raiz, Log, out saida, out cod, 1800);
                Log(cod == 0 ? "Painel: dependencias OK." : "[!] npm install do painel falhou (codigo " + cod + ").");

                Log("=== 4) Servico do WhatsApp (npm install) ===");
                string zapDir = Path.Combine(raiz, @"servicos\whatsapp");
                if (Directory.Exists(zapDir))
                {
                    Sistema.Rodar("cmd.exe", "/c npm install", zapDir, Log, out saida, out cod, 1200);
                    Log(cod == 0 ? "WhatsApp: dependencias OK." : "[!] npm install do WhatsApp falhou (codigo " + cod + ").");
                }
                else Log("[!] servicos/whatsapp nao encontrado nesta copia.");

                Log("=== 5) Build do painel (se o codigo mudou) ===");
                string buildId = Path.Combine(raiz, @".next\BUILD_ID");
                bool precisaBuild = !File.Exists(buildId);
                if (!precisaBuild)
                {
                    DateTime montado = File.GetLastWriteTime(buildId);
                    if (Sistema.MaisNovoEm(Path.Combine(raiz, "src")) > montado) precisaBuild = true;
                }
                if (precisaBuild)
                {
                    Sistema.Rodar("cmd.exe", "/c npm run build", raiz, Log, out saida, out cod, 1800);
                    Log(cod == 0 ? "Build OK." : "[!] build falhou (codigo " + cod + ").");
                }
                else Log("Build ja esta em dia. Pulando.");
            }

            Log("=== 6) Git (opcional, para atualizacoes futuras) ===");
            bool gitOk = Sistema.Rodar("git", "--version", raiz, null, out saida, out cod, 15) && cod == 0;
            if (!gitOk && viaWinget) WingetInstalar("Git.Git", "Git");
            else if (!gitOk) Log("Git nao instalado (opcional).");

            Log("=== 7) Postiz local (arquivos + Docker) ===");
            Sistema.PrepararPostiz(raiz, Log);
            string postizDir = Path.Combine(raiz, @"servicos\postiz");
            bool dockerCli = Sistema.Rodar("docker", "--version", raiz, null, out saida, out cod, 15) && cod == 0;
            if (!dockerCli && viaWinget) { WingetInstalar("Docker.DockerDesktop", "Docker Desktop"); Log("[!] Docker pode pedir reinicio. Abra o Docker Desktop e rode este instalador de novo para subir o Postiz."); }
            if (!File.Exists(Path.Combine(postizDir, "docker-compose.yml"))) Log("[!] servicos/postiz nao encontrado; nada a subir.");
            else if (!Sistema.DockerNoAr(Log)) Log("[!] Docker nao esta rodando. Abra o Docker Desktop, espere subir e rode de novo (o passo do Postiz e rapido).");
            else
            {
                if (pullPostiz)
                {
                    Log("Baixando imagens novas do Postiz (docker compose pull)...");
                    Sistema.Rodar("docker", "compose pull", postizDir, Log, out saida, out cod, 1800);
                }
                Log("Subindo o Postiz (docker compose up -d)...");
                Sistema.Rodar("docker", "compose up -d", postizDir, Log, out saida, out cod, 1200);
                Log(cod == 0 ? "Postiz subindo em http://localhost:4007 (primeira vez leva alguns minutos)." : "[!] docker compose do Postiz falhou (codigo " + cod + "). Veja o log acima.");
            }

            Log("=== 8) Chrome/Edge ===");
            Log(Sistema.ExisteNavegador() ? "Navegador encontrado (leitura do ML ok)." : "[!] Chrome/Edge nao encontrado: instale o Google Chrome para a leitura do Mercado Livre.");
        }

        private bool PerguntarDesinstalacao(out bool apagarDados, out bool removerRuntimes)
        {
            apagarDados = false;
            removerRuntimes = false;
            using (Form f = new Form())
            {
                f.Text = "Desinstalar Pega Oferta + Postiz";
                f.Width = 520; f.Height = 240;
                f.StartPosition = FormStartPosition.CenterParent;
                f.FormBorderStyle = FormBorderStyle.FixedDialog;
                f.MaximizeBox = false; f.MinimizeBox = false;

                Label lbl = new Label();
                lbl.Text = "Isto encerra o Pega Oferta e o Postiz e remove: dependencias (node_modules), build (.next) e os containers do Postiz.\n\nPor padrao seus dados sao mantidos. Marque abaixo apenas se quer apagar tudo.";
                lbl.AutoSize = false;
                lbl.Width = 480; lbl.Height = 64;
                lbl.Location = new Point(14, 10);
                f.Controls.Add(lbl);

                CheckBox c1 = new CheckBox();
                c1.Text = "Apagar os dados (banco/tags do Pega em dados/ e dados do Postiz)";
                c1.AutoSize = true;
                c1.Location = new Point(14, 84);
                f.Controls.Add(c1);

                CheckBox c2 = new CheckBox();
                c2.Text = "Remover tambem Node, Git e Docker instalados via winget";
                c2.AutoSize = true;
                c2.Location = new Point(14, 110);
                f.Controls.Add(c2);

                Button ok = new Button();
                ok.Text = "Desinstalar";
                ok.Width = 110; ok.Height = 30;
                ok.Location = new Point(270, 150);
                ok.BackColor = Color.FromArgb(180, 40, 40);
                ok.ForeColor = Color.White;
                ok.Click += delegate { f.DialogResult = DialogResult.OK; f.Close(); };
                f.Controls.Add(ok);

                Button canc = new Button();
                canc.Text = "Cancelar";
                canc.Width = 110; canc.Height = 30;
                canc.Location = new Point(390, 150);
                canc.Click += delegate { f.DialogResult = DialogResult.Cancel; f.Close(); };
                f.Controls.Add(canc);

                if (f.ShowDialog(this) != DialogResult.OK) return false;
                apagarDados = c1.Checked;
                removerRuntimes = c2.Checked;
                return true;
            }
        }

        private void MatarPorta(int porta)
        {
            string saida; int cod;
            if (!Sistema.Rodar("cmd.exe", "/c netstat -ano | findstr LISTENING", Sistema.Raiz(), null, out saida, out cod, 30)) return;
            foreach (string linha in (saida ?? "").Split('\n'))
            {
                string[] tok = linha.Trim().Split(new char[] { ' ', '\t' }, StringSplitOptions.RemoveEmptyEntries);
                if (tok.Length < 5) continue;
                string alvo = ":" + porta;
                if (!tok[1].EndsWith(alvo)) continue;
                string pid = tok[tok.Length - 1];
                Log("Encerrando processo na porta " + porta + " (PID " + pid + ")...");
                string s2; int c2;
                Sistema.Rodar("taskkill", "/PID " + pid + " /T /F", Sistema.Raiz(), Log, out s2, out c2, 30);
            }
        }

        private void DesinstalarTudo(bool apagarDados, bool removerRuntimes)
        {
            string raiz = Sistema.Raiz();
            string saida; int cod;

            Log("=== Desinstalar: encerrando o que esta no ar ===");
            MatarPorta(3000);
            MatarPorta(4320);
            foreach (string tarefa in new string[] { "PegaOfertaInicio", "PegaOfertaPostiz" })
            {
                Sistema.Rodar("schtasks", "/Delete /TN " + tarefa + " /F", raiz, null, out saida, out cod, 30);
                Log("Tarefa de inicializacao " + tarefa + ": removida (se existia).");
            }

            Log("=== Desinstalar: Postiz (Docker) ===");
            string postizDir = Path.Combine(raiz, @"servicos\postiz");
            bool dockerCli = Sistema.Rodar("docker", "--version", raiz, null, out saida, out cod, 15) && cod == 0;
            if (dockerCli && File.Exists(Path.Combine(postizDir, "docker-compose.yml")))
            {
                Sistema.Rodar("docker", "compose down", postizDir, Log, out saida, out cod, 600);
                Log(cod == 0 ? "Containers do Postiz encerrados." : "[!] docker compose down falhou (codigo " + cod + ").");
            }
            else Log("Docker ou servicos/postiz ausente: nada a encerrar.");

            Log("=== Desinstalar: arquivos do projeto e dependencias ===");
            foreach (string rel in new string[] { "node_modules", @".next", @"servicos\whatsapp\node_modules" })
            {
                string alvo = Path.Combine(raiz, rel);
                try
                {
                    if (Directory.Exists(alvo)) { Directory.Delete(alvo, true); Log("Removido: " + rel); }
                    else Log("Nao existia: " + rel);
                }
                catch (Exception ex) { Log("[!] Nao consegui remover " + rel + ": " + ex.Message); }
            }

            Log("=== Desinstalar: dados ===");
            if (apagarDados)
            {
                foreach (string rel in new string[] { "dados", @"servicos\postiz\dados" })
                {
                    string alvo = Path.Combine(raiz, rel);
                    try
                    {
                        if (Directory.Exists(alvo)) { Directory.Delete(alvo, true); Log("Dados apagados: " + rel); }
                    }
                    catch (Exception ex) { Log("[!] Nao consegui apagar " + rel + ": " + ex.Message); }
                }
            }
            else Log("Dados mantidos (banco, tags, sessoes e dados do Postiz continuam nas pastas deles).");

            if (removerRuntimes)
            {
                Log("=== Desinstalar: Node, Git e Docker (winget) ===");
                foreach (string id in new string[] { "OpenJS.NodeJS.LTS", "Git.Git", "Docker.DockerDesktop" })
                {
                    if (!Sistema.Winget()) { Log("[!] winget nao encontrado; remova " + id + " manualmente."); continue; }
                    Sistema.Rodar("winget", "uninstall -e --id " + id + " --silent --accept-source-agreements", raiz, Log, out saida, out cod, 1200);
                    Log(id + ": codigo " + cod + ".");
                }
            }
            else Log("Node/Git/Docker mantidos (marque a opcao de remocao total na proxima se quiser tirar).");

            Log("Desinstalacao concluida. O codigo-fonte continua nesta pasta; para voltar, use Instalar/Reparar.");
        }

        private void DesinstalarAsync()
        {
            if (ocupado) return;
            bool apagarDados, removerRuntimes;
            if (!PerguntarDesinstalacao(out apagarDados, out removerRuntimes)) return;
            DefinirOcupado(true);
            System.Threading.Thread t = new System.Threading.Thread(delegate()
            {
                try { DesinstalarTudo(apagarDados, removerRuntimes); }
                catch (Exception ex) { Log("[erro] " + ex.Message); }
                try { Preencher(Verificacao.RodarTudo(Log)); } catch { }
                DefinirOcupado(false);
                Log("Desinstalacao concluida.");
            });
            t.IsBackground = true;
            t.Start();
        }

        private void AbrirUrl(string url)
        {
            try { Process.Start(url); } catch (Exception ex) { Log("[erro] " + ex.Message); }
        }

        private void AbrirPainel()
        {
            if (!Sistema.PortaEmUso(3000))
            {
                Log("Pega Oferta nao esta no ar: subindo com npm run tudo em uma janela nova (feche com Ctrl+C nela)...");
                try
                {
                    ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", "/c npm run tudo");
                    psi.WorkingDirectory = Sistema.Raiz();
                    psi.EnvironmentVariables["PATH"] = Sistema.PathCompleto();
                    Process.Start(psi);
                }
                catch (Exception ex) { Log("[erro] " + ex.Message); return; }
                System.Threading.Thread t = new System.Threading.Thread(delegate()
                {
                    System.Threading.Thread.Sleep(8000);
                    try { Process.Start("http://localhost:3000/instalar"); } catch { }
                });
                t.IsBackground = true;
                t.Start();
            }
            else AbrirUrl("http://localhost:3000");
        }

        [STAThread]
        public static void Main(string[] args)
        {
            // Modo sem tela: so cria a pasta servicos/postiz (arquivos embutidos) onde este exe esta.
            foreach (string a in args)
                if (a == "--preparar-postiz")
                {
                    Sistema.PrepararPostiz(Sistema.Raiz(), delegate(string s) { Console.WriteLine(s); });
                    return;
                }

            // Modo sem tela (util p/ conferencia): InstaladorPegaOferta.exe --verificar
            bool verificar = false;
            foreach (string a in args) if (a == "--verificar") verificar = true;
            if (verificar)
            {
                List<string> linhas = new List<string>();
                List<ItemCheck> itens = Verificacao.RodarTudo(delegate(string s) { linhas.Add(s); Console.WriteLine(s); });
                foreach (ItemCheck i in itens)
                {
                    string linha = i.Status + " | " + i.Nome + " | " + i.Detalhe;
                    linhas.Add(linha);
                    Console.WriteLine(linha);
                }
                try { File.WriteAllLines(Path.Combine(Sistema.Raiz(), "instalador-verificacao.txt"), linhas.ToArray()); } catch { }
                return;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new Janela());
        }
    }
}
