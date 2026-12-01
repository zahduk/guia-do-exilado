-- Ponte entre o poeGuia e o Path of Building sem interface.
-- Carregado depois do HeadlessWrapper.lua, com o diretório atual em pob/src.
local json = require("dkjson")

local function dpsDe(saida)
	if saida.CombinedDPS and saida.CombinedDPS > 0 then return saida.CombinedDPS end
	return saida.TotalDPS or 0
end

-- Devolve o dano da skill principal e se ele vem dos lacaios (o PoB calcula o lacaio à parte).
local function dpsAtual()
	local saida = build.calcsTab.mainOutput
	local dps = dpsDe(saida)
	if dps > 0 then return dps, false end
	if saida.Minion then
		local dpsDoLacaio = dpsDe(saida.Minion)
		if dpsDoLacaio > 0 then return dpsDoLacaio, true end
	end
	return 0, false
end

local function recalcular()
	build.buildFlag = true
	runCallback("OnFrame")
end

-- Muitas builds deixam selecionada uma aura ou um herald, que não causa dano.
-- Nesse caso, a skill principal passa a ser o grupo de gemas com mais dano.
local function escolherSkillDeDano()
	if dpsAtual() > 0 then return end
	local melhorGrupo, melhorDps = nil, 0
	for indice, grupo in ipairs(build.skillsTab.socketGroupList) do
		if grupo.enabled then
			build.mainSocketGroup = indice
			recalcular()
			local dps = dpsAtual()
			if dps > melhorDps then melhorGrupo, melhorDps = indice, dps end
		end
	end
	if melhorGrupo then
		build.mainSocketGroup = melhorGrupo
		recalcular()
	end
end

-- Nome da gema principal de um grupo (a primeira ativa).
local function gemaDoGrupo(grupo)
	for _, gema in ipairs(grupo.gemList or {}) do
		if gema.enabled ~= false and gema.nameSpec then return gema.nameSpec end
	end
	return nil
end

-- Numa build de lacaios, o dano é o de todos os lacaios juntos, não o de um só: soma, como o
-- "Full DPS" do PoB, cada grupo que cria um lacaio com dano, já multiplicado pela quantidade.
-- O PoB repete os lacaios que vêm da árvore ou de itens num grupo à parte ("source"); a cópia
-- não conta quando a mesma gema já está num grupo do jogador.
local function danoDeTodosOsLacaios()
	local lista = build.skillsTab.socketGroupList
	local doJogador = {}
	for _, grupo in ipairs(lista) do
		if not grupo.source and gemaDoGrupo(grupo) then doJogador[gemaDoGrupo(grupo)] = true end
	end
	-- Os grupos que criam lacaios, pelo cálculo que já está feito (sem recalcular grupo por grupo).
	local deLacaio = {}
	for _, skill in ipairs(build.calcsTab.mainEnv.player.activeSkillList) do
		if skill.minion and skill.socketGroup then deLacaio[skill.socketGroup] = true end
	end
	local antes = {}
	for indice, grupo in ipairs(lista) do
		antes[indice] = grupo.includeInFullDPS
		local copia = grupo.source and doJogador[gemaDoGrupo(grupo) or ""]
		grupo.includeInFullDPS = grupo.enabled and not copia and deLacaio[grupo] == true
	end
	local total = build.calcsTab.calcs.calcFullDPS(build, "CALCULATOR", {}, {}).combinedDPS or 0
	for indice, grupo in ipairs(lista) do grupo.includeInFullDPS = antes[indice] end
	return total
end

local function nomeDaSkillPrincipal()
	local skill = build.calcsTab.mainEnv.player.mainSkill
	if not skill then return json.null end
	local gema = skill.activeEffect.srcInstance
	return (gema and gema.nameSpec) or skill.activeEffect.grantedEffect.name
end

local tiposDeDano = { Physical = "fisico", Fire = "fogo", Cold = "frio", Lightning = "raio", Chaos = "caos" }
local danoAoLongoDoTempo = { IgniteDPS = "queimadura", BleedDPS = "sangramento", PoisonDPS = "veneno", TotalDot = "dano-continuo" }

-- Parte de cada tipo de dano nos golpes, conversões entre tipos e dano ao longo do tempo da skill principal.
local function fontesDeDano(danoDeLacaios)
	local saida = build.calcsTab.mainOutput
	local ator = build.calcsTab.mainEnv.player
	if danoDeLacaios then
		saida = saida.Minion
		ator = build.calcsTab.mainEnv.minion
	end
	-- O PoB guarda os números de golpe por passada (mão principal e outra mão); somamos as duas.
	local passadas = { saida.MainHand, saida.OffHand }
	local function somar(campo)
		local soma = saida[campo] or 0
		for _, passada in ipairs(passadas) do soma = soma + (passada[campo] or 0) end
		return soma
	end
	local porTipo, total = {}, 0
	for tipo, nome in pairs(tiposDeDano) do
		porTipo[nome] = somar(tipo .. "HitAverage")
		total = total + porTipo[nome]
	end
	for nome, valor in pairs(porTipo) do
		porTipo[nome] = total > 0 and math.floor(valor / total * 100 + 0.5) or 0
	end

	-- Só interessa a conversão de um tipo que a skill realmente tem de base.
	local conversoes = {}
	local skill = ator and ator.mainSkill
	-- Ganhos aparecem só para o tipo de dano de base mais forte da skill, senão a lista fica enorme.
	local baseMaior, valorMaior = nil, 0
	for de in pairs(tiposDeDano) do
		if somar(de .. "MaxBase") > valorMaior then baseMaior, valorMaior = de, somar(de .. "MaxBase") end
	end
	local function listar(tabela, tipoDeConversao)
		for de, nomeDe in pairs(tiposDeDano) do
			local temBase = somar(de .. "MaxBase") > 0 and (tipoDeConversao == "conversao" or de == baseMaior)
			for para, nomePara in pairs(tiposDeDano) do
				local parte = tabela and tabela[de] and tabela[de][para] or 0
				if temBase and de ~= para and parte >= 0.1 then
					table.insert(conversoes, { de = nomeDe, para = nomePara, porcentagem = math.floor(parte * 100 + 0.5), tipo = tipoDeConversao })
				end
			end
		end
	end
	if skill then
		listar(skill.conversionTable, "conversao")
		listar(skill.gainTable, "ganho")
	end

	local aoLongoDoTempo = {}
	for campo, nome in pairs(danoAoLongoDoTempo) do
		local dps = saida[campo] or 0
		if dps > 0 then table.insert(aoLongoDoTempo, { tipo = nome, dps = dps }) end
	end
	table.sort(aoLongoDoTempo, function(a, b) return a.dps > b.dps end)
	return { porTipo = porTipo, conversoes = conversoes, aoLongoDoTempo = aoLongoDoTempo }
end

-- Grupos de gemas ligadas do conjunto ativo. `principal` marca o grupo da skill principal.
local function gruposDeGemas()
	local grupos = {}
	for indice, grupo in ipairs(build.skillsTab.socketGroupList) do
		if grupo.enabled then
			local gemas = {}
			for _, gema in ipairs(grupo.gemList) do
				if gema.enabled ~= false and (gema.gemId or gema.nameSpec) then
					table.insert(gemas, {
						id = gema.gemId or json.null,
						nome = gema.nameSpec or json.null,
						suporte = gema.gemData and gema.gemData.grantedEffect and gema.gemData.grantedEffect.support == true or false,
					})
				end
			end
			if #gemas > 0 then
				table.insert(grupos, { principal = indice == build.mainSocketGroup, gemas = gemas })
			end
		end
	end
	return grupos
end

-- Linhas de mod de um item como o jogo mostra (com o valor escolhido no PoB), só as da variante ativa.
-- `tipo`: "criado", "fraturado", "profanado", "mutado" ou "normal".
local function linhasDeMod(item, linhas)
	local resultado = {}
	for _, linha in ipairs(linhas or {}) do
		if not linha.variantList or linha.variantList[item.variant] then
			local texto = itemLib.formatModLine(linha)
			if texto then
				table.insert(resultado, {
					texto = texto:gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", ""),
					tipo = linha.crafted and "criado" or linha.fractured and "fraturado" or linha.desecrated and "profanado"
						or linha.mutated and "mutado" or "normal",
				})
			end
		end
	end
	return resultado
end

-- Itens equipados no conjunto ativo (inclui joias da árvore). `nome` é o nome do único; nos outros, o da base.
local function itensEquipados()
	local itens = {}
	for _, slot in ipairs(build.itemsTab.orderedSlots) do
		local item = slot.selItemId and slot.selItemId ~= 0 and build.itemsTab.items[slot.selItemId]
		if item then
			table.insert(itens, {
				slot = slot.slotName,
				nome = (item.rarity == "UNIQUE" or item.rarity == "RELIC") and (item.title or item.name) or (item.baseName or item.name),
				raridade = item.rarity or json.null,
				titulo = item.title or json.null,
				base = item.baseName or json.null,
				nivelDoItem = item.itemLevel or json.null,
				qualidade = item.quality or json.null,
				corrompido = item.corrupted == true,
				sockets = item.itemSocketCount or 0,
				runas = item.runes or {},
				encantamentos = linhasDeMod(item, item.enchantModLines),
				modsDeRuna = linhasDeMod(item, item.runeModLines),
				implicitos = linhasDeMod(item, item.implicitModLines),
				explicitos = linhasDeMod(item, item.explicitModLines),
			})
		end
	end
	return itens
end

-- Passivas do conjunto ativo: pontos gastos (como o PoB conta), os notáveis e keystones escolhidos e os ids de
-- todas as passivas pegas, para desenhar a árvore.
local function passivas()
	local spec = build.spec
	local pontos, pontosDeAscendencia = spec:CountAllocNodes()
	local notaveis = {}
	local nos = {}
	local atributos = {}
	for id, node in pairs(spec.allocNodes) do
		if type(id) == "number" then table.insert(nos, id) end
		-- Passiva de atributo: o nome é o atributo escolhido (Strength, Dexterity ou Intelligence).
		if type(id) == "number" and node.isAttribute and node.dn and node.dn ~= "Attribute" then
			table.insert(atributos, { id = id, nome = node.dn })
		end
		if (node.type == "Notable" or node.type == "Keystone") and node.dn then
			table.insert(notaveis, { nome = node.dn, keystone = node.type == "Keystone", ascendencia = node.ascendancyName ~= nil })
		end
	end
	table.sort(notaveis, function(a, b) return a.nome < b.nome end)
	table.sort(nos)
	return { pontos = pontos, pontosDeAscendencia = pontosDeAscendencia, notaveis = notaveis, nos = nos, atributos = atributos }
end

-- Total sem limite e máximo de uma resistência, calculados sem a penalidade de ato: o app aplica a da fase.
-- O PoB não guarda o máximo na saída; ele é a resistência final mais o que falta para chegar nele.
local function resistencia(saida, elemento)
	local final = saida[elemento .. "Resist"] or 0
	return {
		total = saida[elemento .. "ResistTotal"] or final,
		maximo = final + (saida["Missing" .. elemento .. "Resist"] or 0),
	}
end

-- Calcula os números do conjunto que está ativo no PoB.
local function calcularConjuntoAtivo(titulo, grupoDoAutor)
	-- A penalidade configurada no PoB vale para a build toda; o app aplica a da fase de cada conjunto.
	build.configTab.input.resistancePenalty = 0
	build.mainSocketGroup = math.min(grupoDoAutor, math.max(#build.skillsTab.socketGroupList, 1))
	recalcular()
	escolherSkillDeDano()
	if dpsAtual() == 0 then
		build.mainSocketGroup = math.min(grupoDoAutor, math.max(#build.skillsTab.socketGroupList, 1))
		recalcular()
	end
	local dps, danoDeLacaios = dpsAtual()
	if danoDeLacaios then dps = math.max(dps, danoDeTodosOsLacaios()) end
	local saida = build.calcsTab.mainOutput
	return {
		titulo = titulo or json.null,
		nivel = build.characterLevel,
		skillPrincipal = nomeDaSkillPrincipal(),
		dps = dps,
		danoDeLacaios = danoDeLacaios,
		vida = saida.Life or 0,
		escudoDeEnergia = saida.EnergyShield or 0,
		mana = saida.Mana or 0,
		espirito = saida.Spirit or 0,
		armadura = saida.Armour or 0,
		evasao = saida.Evasion or 0,
		fontesDeDano = fontesDeDano(danoDeLacaios),
		gruposDeGemas = gruposDeGemas(),
		itens = itensEquipados(),
		passivas = passivas(),
		resistencias = {
			fogo = resistencia(saida, "Fire"),
			frio = resistencia(saida, "Cold"),
			raio = resistencia(saida, "Lightning"),
			caos = resistencia(saida, "Chaos"),
		},
	}
end

-- Nomes dos loadouts do PoB: árvore, itens e gemas com o mesmo nome formam um conjunto da build.
local function nomesDosLoadouts()
	build:SyncLoadouts()
	local nomes = {}
	for _, nome in ipairs(build.controls.buildLoadouts.list) do
		if nome ~= "No Loadouts" and not nome:find("^%^7%^7") then table.insert(nomes, nome) end
	end
	return nomes
end

function poeguiaCalcular(xml)
	loadBuildFromXML(xml)
	local grupoDoAutor = build.mainSocketGroup
	local specAtiva = build.treeTab.specList[build.treeTab.activeSpec]
	local tituloAtivo = specAtiva and specAtiva.title
	local conjuntos = {}
	local nomes = nomesDosLoadouts()
	if #nomes <= 1 then
		table.insert(conjuntos, calcularConjuntoAtivo(nomes[1] or tituloAtivo, grupoDoAutor))
	else
		for _, nome in ipairs(nomes) do
			build:SetActiveLoadout(build:GetLoadoutByName(nome))
			local conjunto = calcularConjuntoAtivo(nome, grupoDoAutor)
			conjunto.ativo = nome == tituloAtivo
			table.insert(conjuntos, conjunto)
		end
	end
	local algumAtivo = false
	for _, conjunto in ipairs(conjuntos) do algumAtivo = algumAtivo or conjunto.ativo == true end
	if not algumAtivo then conjuntos[1].ativo = true end
	for _, conjunto in ipairs(conjuntos) do conjunto.ativo = conjunto.ativo == true end
	return json.encode({ conjuntos = conjuntos })
end

-- Lista as gemas dos dados do PoB, para gerar a base de explicações (scripts/extrair-gemas.mjs).
function poeguiaListarGemas()
	local gemas = {}
	for id, gema in pairs(data.gems) do
		local efeito = gema.grantedEffect
		local tags = {}
		for tag in pairs(gema.tags or {}) do table.insert(tags, tag) end
		table.sort(tags)
		table.insert(gemas, {
			id = id,
			nome = gema.name,
			suporte = efeito and efeito.support == true or false,
			tipo = gema.gemType or json.null,
			tags = tags,
			descricao = efeito and efeito.description or json.null,
			nivelMaximo = gema.naturalMaxLevel or json.null,
		})
	end
	table.sort(gemas, function(a, b) return a.id < b.id end)
	return json.encode(gemas)
end
