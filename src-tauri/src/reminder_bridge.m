#import <Foundation/Foundation.h>
#import <UserNotifications/UserNotifications.h>
#include <string.h>

// Called on a Rust blocking worker. Apple invokes completion handlers on its own queue.
@interface JTReminderDelegate : NSObject <UNUserNotificationCenterDelegate>
@end
@implementation JTReminderDelegate
- (void)userNotificationCenter:(UNUserNotificationCenter *)center
       willPresentNotification:(UNNotification *)notification
         withCompletionHandler:(void (^)(UNNotificationPresentationOptions))done {
    if (@available(macOS 11.0, *)) done(UNNotificationPresentationOptionBanner | UNNotificationPresentationOptionList);
    else done(UNNotificationPresentationOptionAlert);
}
@end

static void perform(NSDictionary *input, void (^done)(id)) {
    if (!NSBundle.mainBundle.bundleIdentifier) { done(nil); return; }
    UNUserNotificationCenter *center = UNUserNotificationCenter.currentNotificationCenter;
    static JTReminderDelegate *delegate;
    static dispatch_once_t once;
    dispatch_once(&once, ^{ delegate = [JTReminderDelegate new]; center.delegate = delegate; });
    NSString *action = input[@"action"];
    if ([action isEqualToString:@"status"]) {
        [center getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *s) { done(@(s.authorizationStatus)); }];
    } else if ([action isEqualToString:@"authorize"]) {
        [center requestAuthorizationWithOptions:UNAuthorizationOptionAlert completionHandler:^(BOOL granted, NSError *e) { done(e ? nil : @(granted)); }];
    } else if ([action isEqualToString:@"list"]) {
        [center getPendingNotificationRequestsWithCompletionHandler:^(NSArray<UNNotificationRequest *> *items) {
            NSMutableDictionary *result = [NSMutableDictionary dictionary];
            for (UNNotificationRequest *item in items) {
                if (![item.identifier hasPrefix:@"jobtarget.review."]) continue;
                NSDate *date = [item.trigger isKindOfClass:UNCalendarNotificationTrigger.class]
                    ? [(UNCalendarNotificationTrigger *)item.trigger nextTriggerDate] : nil;
                result[item.identifier] = @(llround(date.timeIntervalSince1970 * 1000));
            }
            done(result);
        }];
    } else if ([action isEqualToString:@"remove"]) {
        [center removePendingNotificationRequestsWithIdentifiers:@[input[@"id"]]];
        done(@YES);
    } else if ([action isEqualToString:@"add"]) {
        NSCalendar *utc = [[NSCalendar alloc] initWithCalendarIdentifier:NSCalendarIdentifierGregorian];
        utc.timeZone = [NSTimeZone timeZoneForSecondsFromGMT:0];
        NSDate *date = [NSDate dateWithTimeIntervalSince1970:[input[@"at"] doubleValue] / 1000];
        NSDateComponents *parts = [utc components:(NSCalendarUnitYear | NSCalendarUnitMonth | NSCalendarUnitDay | NSCalendarUnitHour | NSCalendarUnitMinute | NSCalendarUnitSecond) fromDate:date];
        parts.timeZone = utc.timeZone;
        UNMutableNotificationContent *message = [UNMutableNotificationContent new];
        message.title = @"今日复习提醒";
        message.body = @"有复习任务待处理，打开 JobTarget 查看今日安排。";
        UNNotificationRequest *request = [UNNotificationRequest requestWithIdentifier:input[@"id"] content:message trigger:[UNCalendarNotificationTrigger triggerWithDateMatchingComponents:parts repeats:NO]];
        [center addNotificationRequest:request withCompletionHandler:^(NSError *e){ done(e ? nil : @YES); }];
    } else done(nil);
}

char *jt_notification(const char *json) {
    @autoreleasepool {
        @try {
            NSDictionary *input = [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:json length:strlen(json)] options:0 error:NULL];
            dispatch_semaphore_t ready = dispatch_semaphore_create(0);
            __block id value;
            perform(input, ^(id result) { value = result; dispatch_semaphore_signal(ready); });
            // The first native permission sheet can remain open until the user chooses.
            int seconds = [input[@"action"] isEqualToString:@"authorize"] ? 180 : 15;
            if (dispatch_semaphore_wait(ready, dispatch_time(DISPATCH_TIME_NOW, seconds * (int64_t)NSEC_PER_SEC)) || !value) return NULL;
            NSData *data = [NSJSONSerialization dataWithJSONObject:value options:NSJSONWritingFragmentsAllowed error:NULL];
            return data ? strndup(data.bytes, data.length) : NULL;
        } @catch (NSException *e) { return NULL; }
    }
}
void jt_notification_free(char *value) { free(value); }
