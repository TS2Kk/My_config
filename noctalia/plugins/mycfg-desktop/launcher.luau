local defaultGlyph = "device-desktop-question"
local tooltip = "Desktop · Display profile: "
barWidget.setGlyph(defaultGlyph)
barWidget.setText("")
barWidget.setTooltip(tooltip .. "unknown")
noctalia.setUpdateInterval(2000)

local profiles = {
    mobile = { label = "Built-in eDP-1", glyph = "device-laptop" },
    ["docked-dp1"] = { label = "External DP-1", glyph = "device-desktop" },
    ["docked-dp2"] = { label = "Dual DP-2", glyph = "devices" },
    ["docked-dp1-dual"] = { label = "Dual DP-1", glyph = "devices" },
    ["docked-dp2-external"] = { label = "External DP-2", glyph = "device-desktop" },
}
local currentProfile = nil
local running = false

function update()
    if running then return end
    running = noctalia.runAsync({ "env", "LC_ALL=C", "kanshictl", "status" }, function(result)
        running = false
        local profile = result.exitCode == 0 and not result.timedOut
            and result.stdout:match("^Current profile: ([%w_-]+)%s*$")
            or nil
        if profile == currentProfile then return end
        currentProfile = profile
        local presentation = profiles[profile]
        barWidget.setGlyph(presentation and presentation.glyph or defaultGlyph)
        barWidget.setTooltip(tooltip .. (presentation and presentation.label or profile or "unknown"))
    end, 1500)
end

function onClick()
    noctalia.togglePanel("mycfg/desktop:panel")
end
