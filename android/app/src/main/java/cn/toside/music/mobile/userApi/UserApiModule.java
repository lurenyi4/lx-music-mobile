package cn.toside.music.mobile.userApi;

import android.os.Bundle;
import android.os.Handler;
import android.os.Message;
import android.util.Log;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.ReadableMap;
import java.lang.Thread;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class UserApiModule extends ReactContextBaseJavaModule {
  private final Map<String, JavaScriptThread> threads = new HashMap<>();
  private String primaryApiId = null;
  private final ReactApplicationContext reactContext;
  private UtilsEvent utilsEvent;

  private int listenerCount = 0;

  UserApiModule(ReactApplicationContext reactContext) {
    super(reactContext);
    this.utilsEvent = null;
    this.reactContext = reactContext;
  }

  @Override
  public String getName() {
    return "UserApiModule";
  }

  @ReactMethod
  public void addListener(String eventName) {
    if (listenerCount == 0) {
      // Set up any upstream listeners or background tasks as necessary
    }

    listenerCount += 1;
  }

  @ReactMethod
  public void removeListeners(Integer count) {
    listenerCount -= count;
    if (listenerCount == 0) {
      // Remove upstream listeners, stop unnecessary background tasks
    }
  }

  private void stopAndRemoveThreadLocked(String apiId) {
    JavaScriptThread existing = this.threads.remove(apiId);
    if (existing == null) return;
    Handler handler = existing.getHandler();
    if (handler != null) {
      handler.sendEmptyMessage(HandlerWhat.DESTROY);
    }
    existing.stopThread();
  }

  @ReactMethod
  public void loadScriptById(String apiId, ReadableMap data) {
    if (apiId == null || apiId.isEmpty()) return;
    Bundle info = Arguments.toBundle(data);
    JavaScriptThread thread;
    synchronized (this.threads) {
      if (this.utilsEvent == null) this.utilsEvent = new UtilsEvent(this.reactContext);
      stopAndRemoveThreadLocked(apiId);
      thread = new JavaScriptThread(this.reactContext, info);
      JsHandler jsMainHandler = new JsHandler(this.reactContext.getMainLooper(), this.utilsEvent, apiId);
      thread.prepareHandler(jsMainHandler);
      this.threads.put(apiId, thread);
      thread.setUncaughtExceptionHandler((t, ex) -> {
        Message message = jsMainHandler.obtainMessage();
        message.what = HandlerWhat.LOG;
        message.obj = new Object[]{"error", "Uncaught exception in JavaScriptThread[" + apiId + "]: " + ex.getMessage()};
        jsMainHandler.sendMessage(message);
        Log.e("JavaScriptThread", "Uncaught exception in JavaScriptThread[" + apiId + "]: " + ex.getMessage());
      });
      thread.getHandler().sendEmptyMessage(HandlerWhat.INIT);
    }
    Log.d("UserApi", "Loaded script [" + apiId + "] on Module Thread id: " + Thread.currentThread().getId());
  }

  @ReactMethod
  public void loadScript(ReadableMap data) {
    String id = data != null && data.hasKey("id") ? data.getString("id") : "__default__";
    if (id == null || id.isEmpty()) id = "__default__";
    synchronized (this.threads) {
      if (this.primaryApiId != null && !this.primaryApiId.equals(id)) {
        stopAndRemoveThreadLocked(this.primaryApiId);
      }
      this.primaryApiId = id;
    }
    loadScriptById(id, data);
  }

  @ReactMethod
  public boolean sendActionById(String apiId, String action, String info) {
    if (apiId == null || apiId.isEmpty()) return false;
    JavaScriptThread thread;
    synchronized (this.threads) {
      thread = this.threads.get(apiId);
    }
    if (thread == null) return false;
    Handler jsHandler = thread.getHandler();
    if (jsHandler == null) return false;
    Message message = jsHandler.obtainMessage();
    message.what = HandlerWhat.ACTION;
    message.obj = new Object[]{action, info};
    jsHandler.sendMessage(message);
    return true;
  }

  @ReactMethod
  public boolean sendAction(String action, String info) {
    String targetId;
    synchronized (this.threads) {
      targetId = this.primaryApiId;
    }
    return sendActionById(targetId, action, info);
  }

  @ReactMethod
  public void destroyById(String apiId) {
    if (apiId == null || apiId.isEmpty()) return;
    synchronized (this.threads) {
      stopAndRemoveThreadLocked(apiId);
      if (apiId.equals(this.primaryApiId)) {
        this.primaryApiId = null;
      }
    }
  }

  @ReactMethod
  public void destroyAll() {
    synchronized (this.threads) {
      List<String> keys = new ArrayList<>(this.threads.keySet());
      for (String key : keys) {
        stopAndRemoveThreadLocked(key);
      }
      this.primaryApiId = null;
    }
  }

  @ReactMethod
  public void destroy() {
    destroyAll();
  }

  @Override
  public void invalidate() {
    destroyAll();
    super.invalidate();
  }
}
