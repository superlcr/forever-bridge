-- Writes Lua values the way the WoW client writes SavedVariables files:
--
--   ForeverBridgeDB = {
--   <tab>["key"] = value,
--   <tab>[12345] = value,          (integer keys outside the array part)
--   <tab>"value", -- [1]           (array part 1..n as bare entries with an index comment)
--   }
--
-- Tabs indent nested tables. Strings escape backslash, double quote, CR and LF; other control bytes become ddd.
-- Integers are written without a fraction, other numbers with %.14g. The client writes hash keys in table order;
-- this writer sorts them so the fixture is reproducible. Readers must not depend on key order.
local W = {}
local char = string.char
local BS, DQ, NL, CR, TAB = char(92), char(34), char(10), char(13), char(9)
local CONTROL = "[%z" .. char(1) .. "-" .. char(8) .. char(11) .. char(12) .. char(14) .. "-" .. char(31) .. "]"

local function quote(s)
  s = s:gsub(BS, BS .. BS):gsub(DQ, BS .. DQ):gsub(NL, BS .. "n"):gsub(CR, BS .. "r")
  s = s:gsub(CONTROL, function(c) return BS .. string.byte(c) end)
  return DQ .. s .. DQ
end

local function number(n)
  if n ~= n then return "nan" end
  if n == math.huge then return "inf" end
  if n == -math.huge then return "-inf" end
  if n == math.floor(n) and math.abs(n) < 2 ^ 53 then return string.format("%.0f", n) end
  return string.format("%.14g", n)
end

local function scalar(v)
  local t = type(v)
  if t == "string" then return quote(v) end
  if t == "number" then return number(v) end
  if t == "boolean" then return tostring(v) end
end

local function keyText(k)
  return "[" .. scalar(k) .. "]"
end

local function keyLess(a, b)
  local ta, tb = type(a), type(b)
  if ta ~= tb then return ta == "number" end
  if ta == "number" or ta == "string" then return a < b end
  return tostring(a) < tostring(b)
end

local function write(out, v, depth)
  local s = scalar(v)
  if s then out[#out + 1] = s; return end
  if type(v) ~= "table" then out[#out + 1] = "nil"; return end
  out[#out + 1] = "{" .. NL
  local indent = string.rep(TAB, depth + 1)
  local n = 0
  while v[n + 1] ~= nil do n = n + 1 end
  for i = 1, n do
    out[#out + 1] = indent
    write(out, v[i], depth + 1)
    out[#out + 1] = ", -- [" .. i .. "]" .. NL
  end
  local keys = {}
  for k in pairs(v) do
    if not (type(k) == "number" and k >= 1 and k <= n and k == math.floor(k)) then keys[#keys + 1] = k end
  end
  table.sort(keys, keyLess)
  for _, k in ipairs(keys) do
    local value = v[k]
    if scalar(value) or type(value) == "table" then
      out[#out + 1] = indent .. keyText(k) .. " = "
      write(out, value, depth + 1)
      out[#out + 1] = "," .. NL
    end
  end
  out[#out + 1] = string.rep(TAB, depth) .. "}"
end

-- vars = { { name, value }, ... } in file order.
function W.serialize(vars)
  local out = { NL }
  for _, row in ipairs(vars) do
    out[#out + 1] = row[1] .. " = "
    write(out, row[2], 0)
    out[#out + 1] = NL
  end
  return table.concat(out)
end

return W
