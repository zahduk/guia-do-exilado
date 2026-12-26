-- Headless bootstrap for Path of Building Community (PoE2).
-- Adapted from PoB's MIT-licensed src/HeadlessWrapper.lua; see
-- packaging/THIRD_PARTY_NOTICES.txt for copyright and license details.

assert(POE2VALUE_SIMPLEGRAPHIC_DEF, "POE2VALUE_SIMPLEGRAPHIC_DEF is required")
assert(POE2VALUE_POB_PROGRAM, "POE2VALUE_POB_PROGRAM is required")
dofile(POE2VALUE_SIMPLEGRAPHIC_DEF)

function GetVirtualScreenSize()
	return 1920, 1080
end

__callbackTable__ = { }

function runCallback(name, ...)
	if __callbackTable__[name] then
		return __callbackTable__[name](...)
	elseif __mainObject__ and __mainObject__[name] then
		return __mainObject__[name](__mainObject__, ...)
	end
end

local l_require = require
function require(name)
	-- The headless worker does not use PoB's update/network UI.
	if name == "lcurl.safe" then
		return
	end
	return l_require(name)
end

-- utf8 stand-in: begin
-- Outside Windows PoB's lua-utf8.dll cannot load. The headless run only reaches it to group digits
-- (formatNumSep): reverse and sub keep whole characters, the rest is the byte-wise string library.
if jit.os ~= "Windows" and not pcall(l_require, "lua-utf8") then
	local function chars(s)
		local t = { }
		for c in s:gmatch("[%z\1-\127\194-\244][\128-\191]*") do
			t[#t + 1] = c
		end
		return t
	end
	package.loaded["lua-utf8"] = setmetatable({
		reverse = function(s)
			local t = chars(s)
			for i = 1, math.floor(#t / 2) do
				t[i], t[#t - i + 1] = t[#t - i + 1], t[i]
			end
			return table.concat(t)
		end,
		sub = function(s, i, j)
			local t = chars(s)
			i, j = i or 1, j or -1
			if i < 0 then i = #t + i + 1 end
			if j < 0 then j = #t + j + 1 end
			return table.concat(t, "", math.max(i, 1), math.min(j, #t))
		end,
	}, { __index = string })
end
-- utf8 stand-in: end

-- Launch.lua opens with a "#@ SimpleGraphic" line. PoB's own LuaJIT (Windows) skips it, the system's only skips
-- "#!": there the line is blanked (line numbers stay the same) before the file is loaded.
local launchPath = POE2VALUE_POB_PROGRAM .. "/Launch.lua"
if jit.os == "Windows" then
	dofile(launchPath)
else
	local launchFile = assert(io.open(launchPath, "rb"))
	local launchSource = launchFile:read("*a"):gsub("^#[^\r\n]*", "")
	launchFile:close()
	assert(loadstring(launchSource, "@" .. launchPath))()
end

-- Prevent loading ModCache, matching PoB's upstream headless wrapper.
__mainObject__.continuousIntegrationMode = os.getenv("CI")
-- The comparator must never update or mutate the user's installed PoB directory.
__mainObject__.CheckForUpdate = function() end

runCallback("OnInit")

-- On its first frame PoB reads every unique and rare item of the game, for the lists of its Items tab. The engine only
-- needs the entry of a unique in the build or under test, so each one is read when it is asked for.
local function read_uniques_on_demand(main)
	local db, tasks = main.uniqueDB, main.onFrameFuncs
	if not (tasks and tasks.LoadItems and db and db.list and next(db.list) == nil and main.rareDB and data and data.uniques and itemLib and itemLib.addRuneforgingBaseVariants) then return end
	local by_title = {}
	for _, list in pairs(data.uniques) do
		for _, raw in pairs(list) do
			local title = (sanitiseText and sanitiseText(raw) or raw):match("[^\r\n]+")
			if not title then return end
			by_title[title] = by_title[title] or {}
			table.insert(by_title[title], raw)
		end
	end
	setmetatable(db.list, { __index = function(list, name)
		local title = tostring(name):match("^(.*), ") or name
		local raws = by_title[title]
		by_title[title] = nil
		for _, raw in ipairs(raws or {}) do
			local item = new("Item"):Item(raw, "UNIQUE", true)
			if item.base then
				itemLib.addRuneforgingBaseVariants(item)
				rawset(list, item.name, item)
			end
		end
		return rawget(list, name)
	end })
	tasks.LoadItems = nil
	db.loading, main.rareDB.loading = nil, nil
end
read_uniques_on_demand(__mainObject__.main)

runCallback("OnFrame")

if __mainObject__.promptMsg then
	error("Path of Building startup failed: " .. tostring(__mainObject__.promptMsg))
end

build = __mainObject__.main.modes["BUILD"]

function newBuild()
	if GlobalCache and GlobalCache.cachedData then
		wipeGlobalCache()
	end
	__mainObject__.main:SetMode("BUILD", false, "Guia do Exilado headless build")
	runCallback("OnFrame")
end

function loadBuildFromXML(xmlText, name)
	__mainObject__.main:SetMode("BUILD", false, name or "", xmlText)
	runCallback("OnFrame")
end

function loadBuildFromJSON(characterJSON)
	__mainObject__.main:SetMode("BUILD", false, "")
	runCallback("OnFrame")
	local dkjson = require "dkjson"
	local input = dkjson.decode(characterJSON)
	build.importTab:ImportItemsAndSkills(input)
	build.importTab:ImportPassiveTreeAndJewels(input)
end
