/* Portal TACS — painel de famílias estratificadas (RH, R1, R2, R3) na tela inicial.
   Cada família é contada uma vez só (pelo prontuário; sem prontuário, pelo nome + rua), valendo a avaliação mais recente.
   Basta incluir <script src="painel.js"></script> no fim do index.html. */
(function(){
  'use strict';
  var COR = {RH:'#3b9ae1', R1:'#4c9a2a', R2:'#c98f00', R3:'#9b2335'};
  var ultimaUid = null, ultimaHora = 0, carregando = false;

  function css(){
    if(document.getElementById('painel-css')) return;
    var s = document.createElement('style'); s.id = 'painel-css';
    s.textContent =
      '#painel-resumo{max-width:960px;margin:22px auto 4px;padding:0 16px;text-align:center}' +
      '#painel-resumo .pr-titulo{font:700 .78rem/1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;letter-spacing:.12em;color:#62766f;margin:0 0 12px}' +
      '#painel-resumo .pr-linha{display:flex;flex-wrap:wrap;justify-content:center;gap:14px}' +
      '#painel-resumo .pr-card{flex:1 1 130px;max-width:180px;background:#fff;border-radius:16px;padding:16px 10px 12px;box-shadow:0 2px 10px rgba(15,60,50,.10)}' +
      '#painel-resumo .pr-num{font:800 2.2rem/1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}' +
      '#painel-resumo .pr-rot{margin-top:6px;font:700 .72rem/1.2 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;letter-spacing:.06em;color:#62766f;text-transform:uppercase}' +
      '#painel-resumo .pr-sub{margin-top:2px;font:500 .7rem/1.2 system-ui,sans-serif;color:#8a9a94}' +
      '#painel-resumo .pr-meta{max-width:560px;margin:16px auto 0;background:#fff;border-radius:14px;padding:12px 16px;box-shadow:0 2px 10px rgba(15,60,50,.08);font:600 .9rem/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#17302b}' +
      '#painel-resumo .pr-barra{height:10px;border-radius:6px;background:#e3efe9;margin:8px 0 6px;overflow:hidden}' +
      '#painel-resumo .pr-barra i{display:block;height:100%;background:#0f766e;border-radius:6px}' +
      '#painel-resumo .pr-meta button{font:inherit;font-size:.82rem;cursor:pointer;border:1px solid #0f766e;color:#0f766e;background:#fff;border-radius:8px;padding:4px 12px;margin-left:6px}' +
      '#painel-resumo .pr-meta button.cheio{background:#0f766e;color:#fff}' +
      '#painel-resumo .pr-meta input{width:96px;font:inherit;padding:5px 8px;border:1px solid #a9c7c0;border-radius:8px}' +
      '#painel-resumo .pr-meta .pr-ajuda{font-weight:500;font-size:.78rem;color:#62766f;margin-top:4px}' +
      '#painel-resumo .pr-nota{margin-top:12px;font:500 .8rem/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#62766f}';
    document.head.appendChild(s);
  }

  function norm(s){
    return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function chaveFamilia(f){
    var p = norm(f.prontuario);
    return p ? 'p:' + p : 'n:' + norm(f.nome) + '|' + norm(f.rua);
  }
  function quando(f){ return (f.updated || '') + '|' + (f.data || ''); }

  // Conta cada família uma vez, ficando com o registro mais recente
  function contar(familias){
    var mapa = {}, tot = {RH:0, R1:0, R2:0, R3:0, total:0};
    familias.forEach(function(f){
      if(!f.risco || !norm(f.nome) && !norm(f.prontuario)) return;
      var k = chaveFamilia(f), atual = mapa[k];
      if(!atual || (f.data || '') > (atual.data || '') || ((f.data || '') === (atual.data || '') && quando(f) >= quando(atual))) mapa[k] = f;
    });
    Object.keys(mapa).forEach(function(k){
      var r = mapa[k].risco;
      if(tot[r] !== undefined){ tot[r]++; tot.total++; }
    });
    return tot;
  }

  function cliente(){
    try{ if(typeof sb !== 'undefined' && sb) return sb; }catch(e){}
    return null;
  }

  async function buscarServidor(c){
    var campos = ['prontuario,nome,rua,risco,planilhas_risco(data,updated_at)', 'prontuario,nome,risco,planilhas_risco(data,updated_at)'];
    for(var t = 0; t < campos.length; t++){
      var todas = [], de = 0, erro = null;
      for(;;){
        var r = await c.from('familias_risco').select(campos[t]).range(de, de + 999);
        if(r.error){ erro = r.error; break; }
        var lote = r.data || [];
        lote.forEach(function(x){
          var p = x.planilhas_risco || {};
          todas.push({prontuario:x.prontuario, nome:x.nome, rua:x.rua, risco:x.risco, data:p.data || '', updated:p.updated_at || ''});
        });
        if(lote.length < 1000) break;
        de += 1000;
      }
      if(!erro) return todas;
      if(erro.code !== '42703' && !/column|rua/i.test(String(erro.message || ''))) throw erro;   // sem a coluna rua: tenta de novo sem ela
    }
    throw new Error('não foi possível ler as famílias');
  }

  async function buscarMeta(c){
    try{
      var r = await c.rpc('minha_meta');
      if(r.error) return {ok:false};
      var v = r.data;
      if(Array.isArray(v)) v = v[0];
      return {ok:true, valor: (typeof v === 'number' && v > 0) ? v : null};
    }catch(e){ return {ok:false}; }
  }

  function pendentesLocais(){
    var lista = [];
    try{
      if(window.TACS && TACS.pendentes){
        TACS.pendentes('risco').forEach(function(it){
          var cab = (it.payload && it.payload.cab) || {};
          ((it.payload && it.payload.rows) || []).forEach(function(r){
            lista.push({prontuario:r.prontuario, nome:r.nome, rua:r.rua || cab.rua, risco:r.risco, data:cab.data || '', updated:cab.updated_at || '9'});
          });
        });
      }
    }catch(e){}
    return lista;
  }

  function papel(){
    try{ return (window.ACESSO && ACESSO.perfil && ACESSO.perfil.papel) || 'tacs'; }catch(e){ return 'tacs'; }
  }

  function desenhar(tot, rotulo, nota, meta, c, ehGestor){
    css();
    var tela = document.getElementById('tela-modulos'); if(!tela) return;
    var box = document.getElementById('painel-resumo');
    if(!box){
      box = document.createElement('div'); box.id = 'painel-resumo';
      var ref = tela.querySelector('.titulo-sec') || tela.querySelector('.cards');
      if(ref) ref.parentNode.insertBefore(box, ref); else tela.appendChild(box);
    }
    box.textContent = '';
    var t = document.createElement('div'); t.className = 'pr-titulo'; t.textContent = rotulo; box.appendChild(t);
    var linha = document.createElement('div'); linha.className = 'pr-linha'; box.appendChild(linha);
    [['total','Famílias','#0f766e',''], ['RH','RH','',''], ['R1','R1','',''], ['R2','R2','',''], ['R3','R3','','']].forEach(function(x){
      var c = document.createElement('div'); c.className = 'pr-card';
      var n = document.createElement('div'); n.className = 'pr-num'; n.style.color = x[2] || COR[x[0]]; n.textContent = tot[x[0]];
      var l = document.createElement('div'); l.className = 'pr-rot'; l.textContent = x[1];
      c.appendChild(n); c.appendChild(l);
      if(x[0] !== 'total' && tot.total){
        var p = document.createElement('div'); p.className = 'pr-sub'; p.textContent = Math.round(tot[x[0]] * 100 / tot.total) + '%'; c.appendChild(p);
      }
      linha.appendChild(c);
    });
    if(meta && meta.ok) blocoMeta(box, tot, meta, c, ehGestor);
    var nt = document.createElement('div'); nt.className = 'pr-nota'; nt.textContent = nota; box.appendChild(nt);
  }

  function blocoMeta(box, tot, meta, c, ehGestor){
    var m = document.createElement('div'); m.className = 'pr-meta'; box.appendChild(m);
    var valor = meta.valor;
    if(ehGestor){
      if(!valor){ m.textContent = 'Meta da equipe: os TACS ainda não informaram a meta de famílias da microárea.'; return; }
      m.appendChild(document.createTextNode('Equipe: ' + tot.total + ' de ' + valor + ' famílias da meta (' + Math.min(100, Math.round(tot.total * 100 / valor)) + '%)'));
      barra(m, tot.total, valor);
      return;
    }
    function formulario(){
      m.textContent = '';
      m.appendChild(document.createTextNode('Quantas famílias tem a sua microárea no e-SUS? '));
      var inp = document.createElement('input'); inp.type = 'number'; inp.min = 1; inp.inputMode = 'numeric'; inp.placeholder = 'Ex.: 250';
      if(valor) inp.value = valor;
      var ok = document.createElement('button'); ok.type = 'button'; ok.className = 'cheio'; ok.textContent = 'Salvar';
      var cancela = document.createElement('button'); cancela.type = 'button'; cancela.textContent = 'Cancelar';
      var aviso = document.createElement('div'); aviso.className = 'pr-ajuda';
      ok.onclick = async function(){
        var n = Math.floor(Number(inp.value));
        if(!(n >= 1 && n <= 100000)){ aviso.textContent = 'Informe um número entre 1 e 100000.'; return; }
        if(!navigator.onLine){ aviso.textContent = 'Sem internet: salve a meta quando a conexão voltar.'; return; }
        ok.disabled = true; aviso.textContent = 'Salvando...';
        var r = await c.rpc('definir_minha_meta', {p_meta: n});
        if(r.error){ aviso.textContent = 'Não foi possível salvar: ' + r.error.message; ok.disabled = false; return; }
        atualizar(true);
      };
      cancela.onclick = function(){ vista(); };
      m.appendChild(inp); m.appendChild(ok); if(valor) m.appendChild(cancela); m.appendChild(aviso);
      inp.focus();
    }
    function vista(){
      m.textContent = '';
      if(!valor){
        m.appendChild(document.createTextNode('Defina a meta da sua microárea para acompanhar quanto já foi estratificado.'));
        var b = document.createElement('button'); b.type = 'button'; b.className = 'cheio'; b.textContent = 'Definir meta'; b.onclick = formulario; m.appendChild(b);
        return;
      }
      var pc = Math.round(tot.total * 100 / valor);
      m.appendChild(document.createTextNode('Você estratificou ' + tot.total + ' de ' + valor + ' famílias · ' + pc + '%'));
      var b2 = document.createElement('button'); b2.type = 'button'; b2.textContent = 'Alterar meta'; b2.onclick = formulario; m.appendChild(b2);
      barra(m, tot.total, valor);
      if(tot.total > valor){
        var ex = document.createElement('div'); ex.className = 'pr-ajuda';
        ex.textContent = 'Passou da meta: confira se a meta está correta ou se há famílias repetidas.'; m.appendChild(ex);
      } else if(tot.total === valor){
        var ok2 = document.createElement('div'); ok2.className = 'pr-ajuda'; ok2.textContent = 'Meta atingida!'; m.appendChild(ok2);
      } else {
        var fa = document.createElement('div'); fa.className = 'pr-ajuda'; fa.textContent = 'Faltam ' + (valor - tot.total) + ' famílias.'; m.appendChild(fa);
      }
    }
    vista();
  }
  function barra(m, parte, total){
    var b = document.createElement('div'); b.className = 'pr-barra';
    var i = document.createElement('i'); i.style.width = Math.min(100, Math.round(parte * 100 / total)) + '%'; b.appendChild(i); m.appendChild(b);
  }

  function fmt(ts){
    var d = new Date(ts);
    return d.toLocaleString('pt-BR', {day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit', timeZone:'America/Sao_Paulo'});
  }

  async function atualizar(forcar){
    var tela = document.getElementById('tela-modulos');
    if(!tela || tela.classList.contains('hidden') || carregando) return;
    var c = cliente(); if(!c) return;
    var papelAtual = papel();
    if(papelAtual === 'admin'){ var b = document.getElementById('painel-resumo'); if(b) b.remove(); return; }
    var uid = null;
    try{ var s = await c.auth.getSession(); uid = s && s.data && s.data.session && s.data.session.user.id; }catch(e){}
    if(!uid && window.TACS && TACS.sessaoLocal){ var sl = TACS.sessaoLocal(); uid = sl && sl.user && sl.user.id; }
    if(!uid) return;
    if(!forcar && uid === ultimaUid && Date.now() - ultimaHora < 60000) return;
    carregando = true;
    var rotulo = papelAtual === 'gestor' ? 'FAMÍLIAS ESTRATIFICADAS PELA SUA EQUIPE' : 'SUAS FAMÍLIAS ESTRATIFICADAS';
    var chave = 'tacs_painel_' + uid;
    try{
      var pend = pendentesLocais();
      if(!navigator.onLine) throw {offline:true};
      var servidor = await buscarServidor(c);
      var tot = contar(servidor.concat(pend));
      var meta = await buscarMeta(c);
      try{ localStorage.setItem(chave, JSON.stringify({tot:contar(servidor), meta:meta, ts:Date.now()})); }catch(e){}
      desenhar(tot, rotulo, 'Cada família é contada uma vez, pela avaliação mais recente.' + (pend.length ? ' Inclui registros aguardando envio.' : ''), meta, c, papelAtual === 'gestor');
      ultimaUid = uid; ultimaHora = Date.now();
    }catch(e){
      var cache = null;
      try{ cache = JSON.parse(localStorage.getItem(chave) || 'null'); }catch(x){}
      if(cache && cache.tot){
        var tot2 = cache.tot, pend2 = pendentesLocais();
        desenhar(tot2, rotulo, 'Sem conexão: números de ' + fmt(cache.ts) + '.' + (pend2.length ? ' Há registros aguardando envio.' : ''), cache.meta, c, papelAtual === 'gestor');
      } else {
        var box = document.getElementById('painel-resumo'); if(box) box.remove();
      }
    } finally { carregando = false; }
  }

  function iniciar(){
    var tela = document.getElementById('tela-modulos');
    if(!tela) return;
    new MutationObserver(function(){ atualizar(false); }).observe(tela, {attributes:true, attributeFilter:['class']});
    window.addEventListener('online', function(){ atualizar(true); });
    document.addEventListener('visibilitychange', function(){ if(!document.hidden) atualizar(false); });
    setTimeout(function(){ atualizar(false); }, 800);
    setTimeout(function(){ atualizar(false); }, 2500);   // depois da verificação de assinatura/perfil
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
})();
