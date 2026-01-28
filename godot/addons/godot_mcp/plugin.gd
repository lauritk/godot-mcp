@tool
extends EditorPlugin

const MCPModuleManager := preload("res://addons/godot_mcp/core/module_manager.gd")
const MCPModuleConfig := preload("res://addons/godot_mcp/core/module_config.gd")

const GAME_BRIDGE_AUTOLOAD := "MCPGameBridge"
const GAME_BRIDGE_PATH := "res://addons/godot_mcp/game_bridge/mcp_game_bridge.gd"

const SETTING_BIND_MODE := "godot_mcp/bind_mode"
const SETTING_CUSTOM_BIND_IP := "godot_mcp/custom_bind_ip"
const SETTING_PORT_OVERRIDE_ENABLED := "godot_mcp/port_override_enabled"
const SETTING_PORT_OVERRIDE := "godot_mcp/port_override"

var _module_manager: MCPModuleManager
var _current_bind_address := MCPConstants.LOCALHOST_BIND_ADDRESS
var _current_bind_mode: MCPEnums.BindMode = MCPEnums.BindMode.LOCALHOST


func _enter_tree() -> void:
	MCPLog.info("Plugin initializing...")
	
	# Ensure all settings exist
	_ensure_game_bridge_autoload()
	_ensure_bind_settings()
	MCPModuleConfig.ensure_settings()
	
	# Initialize module system
	_module_manager = MCPModuleManager.new()
	add_child(_module_manager)
	_module_manager.setup(self)
	
	# Connect module events
	_module_manager.module_loaded.connect(_on_module_loaded)
	_module_manager.module_failed.connect(_on_module_failed)
	_module_manager.all_modules_loaded.connect(_on_all_modules_loaded)
	
	# Register all modules
	_register_modules()
	
	# Load all modules
	var config := _build_module_config()
	_module_manager.load_all_modules(config)
	
	MCPLog.info("Plugin initialized with module system")


func _exit_tree() -> void:
	if _module_manager:
		_module_manager.unload_all_modules()
		_module_manager.queue_free()
		_module_manager = null
	
	MCPLog.info("Plugin disabled")


func _register_modules() -> void:
	# Core modules in dependency order
	_module_manager.register_module("debugger", "res://addons/godot_mcp/core/mcp_debugger_plugin.gd")
	_module_manager.register_module("websocket", "res://addons/godot_mcp/websocket_server.gd")
	_module_manager.register_module("router", "res://addons/godot_mcp/command_router.gd", ["websocket"])
	_module_manager.register_module("ui", "res://addons/godot_mcp/ui/ui_module.gd", ["websocket"])


func _build_module_config() -> Dictionary:
	return {
		"plugin": self,
		"bind_address": _resolve_bind_address(),
		"bind_mode": _get_bind_mode(),
		"port": _get_listen_port()
	}


func _on_module_loaded(module_name: String) -> void:
	# Module loader already logged with timing info, just setup connections
	
	# Setup module-specific connections after load
	if module_name == "websocket":
		var ws = _module_manager.get_module_instance("websocket")
		if ws:
			if not ws.command_received.is_connected(_on_command_received):
				ws.command_received.connect(_on_command_received)
			if not ws.client_connected.is_connected(_on_client_connected):
				ws.client_connected.connect(_on_client_connected)
			if not ws.client_disconnected.is_connected(_on_client_disconnected):
				ws.client_disconnected.connect(_on_client_disconnected)
	
	elif module_name == "ui":
		var ui = _module_manager.get_module_instance("ui")
		if ui:
			var panel = ui.get_panel() if ui.has_method("get_panel") else ui
			if panel:
				add_control_to_bottom_panel(panel, "MCP")
			_setup_bind_ui()
	
	elif module_name == "debugger":
		var debugger = _module_manager.get_module_instance("debugger")
		if debugger:
			add_debugger_plugin(debugger)


func _on_module_failed(module_name: String, error: String) -> void:
	MCPLog.error("Module '%s' failed: %s" % [module_name, error])
	_update_status("Module '%s' failed: %s" % [module_name, error])


func _on_all_modules_loaded() -> void:
	MCPLog.info("All modules loaded successfully")
	_apply_bind_settings(true)


func get_module_manager() -> MCPModuleManager:
	return _module_manager


func get_debugger_plugin():
	return _module_manager.get_module_instance("debugger")


func _on_command_received(id: String, command: String, params: Dictionary) -> void:
	var router = _module_manager.get_module_instance("router")
	if not router:
		MCPLog.error("Command router not loaded, cannot handle command")
		return
	
	var response = await router.handle_command(command, params)
	response["id"] = id
	
	var ws = _module_manager.get_module_instance("websocket")
	if ws:
		ws.send_response(response)


func _on_client_connected() -> void:
	var ws = _module_manager.get_module_instance("websocket")
	var host_info := ""
	if ws and ws.get_connected_host():
		host_info = " from %s:%d" % [ws.get_connected_host(), ws.get_connected_port()]
	var bind_info := "(%s: %s:%d)" % [MCPEnums.get_mode_name(_current_bind_mode), _current_bind_address, _get_listen_port()]
	_update_status("Connected%s %s" % [host_info, bind_info])
	MCPLog.info("Client connected%s %s" % [host_info, bind_info])


func _on_client_disconnected() -> void:
	_update_status("Disconnected")
	MCPLog.info("Client disconnected")


func _update_status(status: String) -> void:
	var ui = _module_manager.get_module_instance("ui")
	if ui:
		ui.set_status(status)


func _ensure_bind_settings() -> void:
	if not ProjectSettings.has_setting(SETTING_BIND_MODE):
		ProjectSettings.set_setting(SETTING_BIND_MODE, MCPEnums.BindMode.LOCALHOST)
	if not ProjectSettings.has_setting(SETTING_CUSTOM_BIND_IP):
		ProjectSettings.set_setting(SETTING_CUSTOM_BIND_IP, "")
	if not ProjectSettings.has_setting(SETTING_PORT_OVERRIDE_ENABLED):
		ProjectSettings.set_setting(SETTING_PORT_OVERRIDE_ENABLED, false)
	if not ProjectSettings.has_setting(SETTING_PORT_OVERRIDE):
		ProjectSettings.set_setting(SETTING_PORT_OVERRIDE, MCPConstants.DEFAULT_WEBSOCKET_PORT)
	ProjectSettings.save()


func _setup_bind_ui() -> void:
	var ui = _module_manager.get_module_instance("ui")
	if not ui:
		return
	ui.set_config(_get_bind_mode(), _get_custom_bind_ip(), _get_port_override_enabled(), _get_port_override())
	if ui.config_applied and not ui.config_applied.is_connected(_on_config_applied):
		ui.config_applied.connect(_on_config_applied)


func _get_bind_mode() -> MCPEnums.BindMode:
	return ProjectSettings.get_setting(SETTING_BIND_MODE, MCPEnums.BindMode.LOCALHOST) as MCPEnums.BindMode


func _get_custom_bind_ip() -> String:
	return str(ProjectSettings.get_setting(SETTING_CUSTOM_BIND_IP, ""))


func _get_port_override_enabled() -> bool:
	return bool(ProjectSettings.get_setting(SETTING_PORT_OVERRIDE_ENABLED, false))


func _get_port_override() -> int:
	var raw_value := ProjectSettings.get_setting(SETTING_PORT_OVERRIDE, MCPConstants.DEFAULT_WEBSOCKET_PORT)
	var port := int(raw_value)
	if port < MCPConstants.PORT_MIN or port > MCPConstants.PORT_MAX:
		MCPLog.warn("Invalid port override '%s'; falling back to default port %d" % [str(raw_value), MCPConstants.DEFAULT_WEBSOCKET_PORT])
		return MCPConstants.DEFAULT_WEBSOCKET_PORT
	return port


func _get_listen_port() -> int:
	return _get_port_override() if _get_port_override_enabled() else MCPConstants.DEFAULT_WEBSOCKET_PORT


func _resolve_bind_address() -> String:
	match _get_bind_mode():
		MCPEnums.BindMode.WSL:
			var ip := _get_wsl_vethernet_ipv4()
			if ip.is_empty():
				MCPLog.warn("WSL bind mode selected but vEthernet (WSL) IPv4 was not found; falling back to %s" % MCPConstants.LOCALHOST_BIND_ADDRESS)
				return MCPConstants.LOCALHOST_BIND_ADDRESS
			return ip
		MCPEnums.BindMode.CUSTOM:
			var ip := _get_custom_bind_ip().strip_edges()
			if ip.is_empty():
				MCPLog.warn("Custom bind mode selected but no IP was configured; falling back to %s" % MCPConstants.LOCALHOST_BIND_ADDRESS)
				return MCPConstants.LOCALHOST_BIND_ADDRESS
			if not _is_valid_ipv4(ip):
				MCPLog.warn("Custom bind mode selected but IP '%s' is not a valid IPv4 address; falling back to %s" % [ip, MCPConstants.LOCALHOST_BIND_ADDRESS])
				return MCPConstants.LOCALHOST_BIND_ADDRESS
			return ip
		_:
			return MCPConstants.LOCALHOST_BIND_ADDRESS


func _is_valid_ipv4(ip: String) -> bool:
	var s := ip.strip_edges()
	if s.is_empty():
		return false
	var parts := s.split(".")
	if parts.size() != 4:
		return false
	for p in parts:
		if p.is_empty() or not p.is_valid_int():
			return false
		var n := int(p)
		if n < 0 or n > 255:
			return false
	return true


func _get_wsl_vethernet_ipv4() -> String:
	if OS.get_name() != "Windows":
		return ""
	
	var output := []
	var cmd := "try { $ip = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop | Where-Object { $_.InterfaceAlias -like 'vEthernet*WSL*' } | Select-Object -First 1 -ExpandProperty IPAddress); if ($ip) { $ip } else { '' } } catch { '' }"
	var args := ["-NoProfile", "-Command", cmd]
	var code := OS.execute("powershell", args, output, false)
	if code != 0 or output.is_empty():
		return ""
	
	var text := String(output[0]).replace("\r", "")
	for line in text.split("\n"):
		var candidate := String(line).strip_edges()
		if _is_valid_ipv4(candidate):
			return candidate
	return ""


func _restart_server() -> void:
	var ws = _module_manager.get_module_instance("websocket")
	if ws:
		ws.stop_server()
	
	var bind := _resolve_bind_address()
	var port := _get_listen_port()
	_current_bind_address = bind
	_current_bind_mode = _get_bind_mode()
	var mode_name := MCPEnums.get_mode_name(_current_bind_mode)
	
	if ws:
		var err: Error = ws.start_server(port, bind)
		if err != OK:
			_update_status("Failed to bind %s:%d [%s]" % [bind, port, mode_name])
			return
	_update_status("Waiting for connection... (bind %s:%d [%s])" % [bind, port, mode_name])
	MCPLog.info("Server listening on %s:%d [%s]" % [bind, port, mode_name])


func _apply_bind_settings(restart: bool) -> void:
	_current_bind_address = _resolve_bind_address()
	_current_bind_mode = _get_bind_mode()
	if restart:
		_restart_server()
	else:
		_update_status("Waiting for connection... (bind %s:%d [%s])" % [_current_bind_address, _get_listen_port(), MCPEnums.get_mode_name(_current_bind_mode)])


func _on_config_applied(config: Dictionary) -> void:
	ProjectSettings.set_setting(SETTING_BIND_MODE, config.get("bind_mode", MCPEnums.BindMode.LOCALHOST))
	ProjectSettings.set_setting(SETTING_CUSTOM_BIND_IP, str(config.get("custom_ip", "")))
	ProjectSettings.set_setting(SETTING_PORT_OVERRIDE_ENABLED, bool(config.get("port_override_enabled", false)))
	ProjectSettings.set_setting(SETTING_PORT_OVERRIDE, int(config.get("port_override", MCPConstants.DEFAULT_WEBSOCKET_PORT)))
	ProjectSettings.save()
	_apply_bind_settings(true)


func _ensure_game_bridge_autoload() -> void:
	if not ProjectSettings.has_setting("autoload/" + GAME_BRIDGE_AUTOLOAD):
		ProjectSettings.set_setting("autoload/" + GAME_BRIDGE_AUTOLOAD, GAME_BRIDGE_PATH)
		ProjectSettings.save()
		MCPLog.info("Added MCPGameBridge autoload")
