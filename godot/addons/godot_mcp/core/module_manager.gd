@tool
class_name MCPModuleManager
extends Node

signal module_loaded(module_name: String)
signal module_unloaded(module_name: String)
signal module_failed(module_name: String, error: String)
signal module_retrying(module_name: String, attempt: int)
signal all_modules_loaded()

const ModuleLoader := preload("res://addons/godot_mcp/core/module_loader.gd")

var _plugin: EditorPlugin
var _loader: MCPModuleLoader
var _modules: Dictionary = {}  # String -> ModuleLoader.ModuleInstance
var _retry_timers: Dictionary = {}  # String -> Timer
var _load_order: Array[String] = []

# Configuration
var _retry_count: int = 3
var _retry_backoff_base: float = 1.0
var _max_retry_time: float = 30.0
var _auto_reload: bool = true


func _init():
	_loader = MCPModuleLoader.new()


func setup(plugin: EditorPlugin) -> void:
	_plugin = plugin
	_load_configuration()


func _load_configuration() -> void:
	_retry_count = ProjectSettings.get_setting("godot_mcp/module_retry_count", 3)
	_retry_backoff_base = ProjectSettings.get_setting("godot_mcp/module_retry_backoff_base", 1.0)
	_max_retry_time = ProjectSettings.get_setting("godot_mcp/module_max_retry_time", 30.0)
	_auto_reload = ProjectSettings.get_setting("godot_mcp/module_auto_reload", true)


func register_module(name: String, script_path: String, dependencies: Array[String] = []) -> void:
	var module := MCPModuleLoader.ModuleInstance.new(name, script_path, dependencies)
	_modules[name] = module
	_load_order.append(name)
	MCPLog.info("Registered module: %s" % name)


func load_all_modules(config: Dictionary = {}) -> Error:
	MCPLog.info("Loading all modules...")
	
	# Sort by dependencies
	var sorted_modules := _topological_sort()
	
	for module_name in sorted_modules:
		var module: MCPModuleLoader.ModuleInstance = _modules[module_name]
		var err: Error = _loader.load_module(module, _plugin, config)
		if err != OK:
			MCPLog.error("Failed to load module '%s', will retry if enabled" % module_name)
			if _auto_reload:
				_schedule_retry(module)
			else:
				module_failed.emit(module_name, module.last_error)
		else:
			module_loaded.emit(module_name)
	
	_check_all_loaded()
	return OK


func unload_all_modules() -> void:
	MCPLog.info("Unloading all modules...")
	
	# Unload in reverse order
	var reversed := _load_order.duplicate()
	reversed.reverse()
	
	for module_name in reversed:
		var module: MCPModuleLoader.ModuleInstance = _modules[module_name]
		_loader.unload_module(module)
		module_unloaded.emit(module_name)
		
		# Cancel any pending retries
		if _retry_timers.has(module_name):
			var timer: Timer = _retry_timers[module_name]
			timer.stop()
			timer.queue_free()
			_retry_timers.erase(module_name)


func reload_module(module_name: String, config: Dictionary = {}) -> Error:
	if not _modules.has(module_name):
		MCPLog.error("Cannot reload unknown module: %s" % module_name)
		return ERR_DOES_NOT_EXIST
	
	var module: MCPModuleLoader.ModuleInstance = _modules[module_name]
	var err: Error = _loader.reload_module(module, _plugin, config)
	
	if err != OK:
		MCPLog.error("Failed to reload module '%s': %s" % [module_name, module.last_error])
		module_failed.emit(module_name, module.last_error)
	else:
		module_loaded.emit(module_name)
	
	return err


func reload_all_modules(config: Dictionary = {}) -> Error:
	MCPLog.info("Reloading all modules...")
	
	var sorted_modules := _topological_sort()
	var any_failed := false
	
	for module_name in sorted_modules:
		var err: Error = reload_module(module_name, config)
		if err != OK:
			any_failed = true
	
	return ERR_CANT_CREATE if any_failed else OK


func get_module_instance(module_name: String) -> Object:
	if not _modules.has(module_name):
		return null
	var module: MCPModuleLoader.ModuleInstance = _modules[module_name]
	return module.instance


func get_module_state(module_name: String) -> int:
	if not _modules.has(module_name):
		return MCPModuleLoader.ModuleState.UNLOADED
	var module: MCPModuleLoader.ModuleInstance = _modules[module_name]
	return module.state


func get_module_info(module_name: String) -> Dictionary:
	if not _modules.has(module_name):
		return {}
	
	var module: MCPModuleLoader.ModuleInstance = _modules[module_name]
	return {
		"name": module.name,
		"state": module.state,
		"state_name": _get_state_name(module.state),
		"retry_count": module.retry_count,
		"last_error": module.last_error,
		"load_time": module.load_time,
		"dependencies": module.dependencies
	}


func get_all_modules_info() -> Array[Dictionary]:
	var result: Array[Dictionary] = []
	for module_name in _load_order:
		result.append(get_module_info(module_name))
	return result


func is_module_healthy(module_name: String) -> bool:
	if not _modules.has(module_name):
		return false
	var module: MCPModuleLoader.ModuleInstance = _modules[module_name]
	return _loader.check_module_health(module)


func _schedule_retry(module: MCPModuleLoader.ModuleInstance) -> void:
	if module.retry_count >= _retry_count:
		MCPLog.error("Module '%s' exceeded max retry count (%d), giving up" % [module.name, _retry_count])
		module.state = MCPModuleLoader.ModuleState.FAILED
		module_failed.emit(module.name, "Max retries exceeded: " + module.last_error)
		return
	
	module.retry_count += 1
	module.state = MCPModuleLoader.ModuleState.RETRYING
	
	# Calculate backoff time: base * (2 ^ retry_attempt)
	var wait_time := _retry_backoff_base * pow(2, module.retry_count - 1)
	wait_time = min(wait_time, _max_retry_time)
	
	MCPLog.info("Scheduling retry %d/%d for module '%s' in %.1fs" % [module.retry_count, _retry_count, module.name, wait_time])
	module_retrying.emit(module.name, module.retry_count)
	
	# Create or reuse timer
	var timer: Timer
	if _retry_timers.has(module.name):
		timer = _retry_timers[module.name]
		timer.stop()
	else:
		timer = Timer.new()
		timer.one_shot = true
		add_child(timer)
		_retry_timers[module.name] = timer
	
	timer.timeout.connect(_on_retry_timeout.bind(module.name), CONNECT_ONE_SHOT)
	timer.start(wait_time)


func _on_retry_timeout(module_name: String) -> void:
	if not _modules.has(module_name):
		return
	
	var module: MCPModuleLoader.ModuleInstance = _modules[module_name]
	MCPLog.info("Retrying module '%s' (attempt %d/%d)" % [module.name, module.retry_count, _retry_count])
	
	var err: Error = _loader.load_module(module, _plugin, {})
	if err != OK:
		if module.retry_count < _retry_count:
			_schedule_retry(module)
		else:
			module.state = MCPModuleLoader.ModuleState.FAILED
			module_failed.emit(module.name, "Max retries exceeded: " + module.last_error)
	else:
		module_loaded.emit(module.name)
		_check_all_loaded()


func _topological_sort() -> Array[String]:
	# Topological sort using Kahn's algorithm
	var in_degree: Dictionary = {}  # module_name -> int
	var adj_list: Dictionary = {}   # module_name -> Array[String]
	
	# Initialize
	for module_name in _modules:
		in_degree[module_name] = 0
		adj_list[module_name] = []
	
	# Build graph (reverse dependencies)
	for module_name in _modules:
		var module: MCPModuleLoader.ModuleInstance = _modules[module_name]
		for dep in module.dependencies:
			if not _modules.has(dep):
				MCPLog.warn("Module '%s' depends on unknown module '%s'" % [module_name, dep])
				continue
			adj_list[dep].append(module_name)
			in_degree[module_name] += 1
	
	# Start with modules that have no dependencies
	var queue: Array[String] = []
	for module_name in in_degree:
		if in_degree[module_name] == 0:
			queue.append(module_name)
	
	# Process queue
	var sorted: Array[String] = []
	while not queue.is_empty():
		var current := queue.pop_front()
		sorted.append(current)
		
		# Reduce in-degree for dependents
		for dependent in adj_list[current]:
			in_degree[dependent] -= 1
			if in_degree[dependent] == 0:
				queue.append(dependent)
	
	# Check for cycles
	if sorted.size() != _modules.size():
		MCPLog.error("Circular dependency detected in modules!")
		return _load_order.duplicate()  # Fallback to registration order
	
	return sorted


func _check_all_loaded() -> void:
	for module_name in _modules:
		var module: MCPModuleLoader.ModuleInstance = _modules[module_name]
		if module.state != MCPModuleLoader.ModuleState.LOADED:
			return
	all_modules_loaded.emit()


func _get_state_name(state: int) -> String:
	match state:
		MCPModuleLoader.ModuleState.UNLOADED: return "Unloaded"
		MCPModuleLoader.ModuleState.LOADING: return "Loading"
		MCPModuleLoader.ModuleState.LOADED: return "Loaded"
		MCPModuleLoader.ModuleState.FAILED: return "Failed"
		MCPModuleLoader.ModuleState.RETRYING: return "Retrying"
		_: return "Unknown"


func _exit_tree() -> void:
	# Clean up timers
	for timer_name in _retry_timers:
		var timer: Timer = _retry_timers[timer_name]
		if timer:
			timer.stop()
			timer.queue_free()
	_retry_timers.clear()
