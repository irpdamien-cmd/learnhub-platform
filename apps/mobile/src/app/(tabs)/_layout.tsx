import { Tabs } from 'expo-router';
import { Image, type ImageSourcePropType } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMe } from '../../me';
import { FONT, useColors } from '../../ui';

const TABS: [name: string, title: string, icon: ImageSourcePropType][] = [
  ['index', 'Home', require('../../../assets/tab-home.png')], ['library', 'Lessons', require('../../../assets/tab-library.png')], ['tests', 'Tests', require('../../../assets/tab-tests.png')],
  ['timetable', 'Timetable', require('../../../assets/tab-timetable.png')], ['more', 'More', require('../../../assets/tab-more.png')],
];
export default function Layout() {
  const c = useColors();
  const role = useMe().me.role;
  const teacher = role === 'TEACHER';
  const staff = role !== 'TEACHER' && role !== 'STUDENT';
  const { bottom } = useSafeAreaInsets();
  return (
    <Tabs screenOptions={{ headerStyle: { backgroundColor: '#001f54' }, headerTintColor: '#ffffff', headerTitleStyle: { fontFamily: FONT.display }, tabBarActiveTintColor: c.blue, tabBarInactiveTintColor: c.soft, tabBarStyle: { backgroundColor: c.card, borderTopColor: c.line, height: 62 + bottom }, tabBarLabelStyle: { fontFamily: FONT.bold, fontSize: 12, lineHeight: 16 } }}>
      {TABS.map(([name, title, icon]) => <Tabs.Screen key={name} name={name} options={{ title: teacher && name === 'index' ? 'Sessions' : title, ...((teacher || staff) && (name === 'library' || name === 'tests') ? { href: null } : {}), tabBarIcon: ({ color }) => <Image source={icon} alt="" style={{ width: 24, height: 24, tintColor: color as string }} /> }} />)}
    </Tabs>
  );
}
