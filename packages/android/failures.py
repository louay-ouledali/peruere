"""Shows in a few lines why Kotlin tests failed, from the reports of the last run."""
import glob, os, xml.etree.ElementTree as E
for f in glob.glob(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'app/build/test-results/testDebugUnitTest/*.xml')):
    r = E.parse(f).getroot()
    print(r.get('name').split('.')[-1], r.get('tests'), 'tests,', int(r.get('failures')) + int(r.get('errors')), 'failed,', r.get('time'), 's')
    for c in r.iter('testcase'):
        for x in c.findall('failure'):
            print('  ', c.get('name') + '\n     ' + '\n     '.join(l.strip() for i, l in enumerate((x.text or '').splitlines()) if i < 1 or 'app.pocket' in l)[:500])
