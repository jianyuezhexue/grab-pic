import io
import unittest
from unittest.mock import patch
from PIL import Image
import numpy as np

import detector
import main


def echo(pipe):
    try:
        while True:
            pipe.send(pipe.recv())
    except EOFError:
        pass


class Tests(unittest.TestCase):
    def test_lazy_model_lifetime(self):
        engine = main.Engine(target=echo)
        with patch.object(main, "IDLE", 300):
            try:
                self.assertIsNone(engine.process)
                self.assertEqual(engine.run("one"), "one")
                pid = engine.process.pid
                self.assertEqual(engine.run("two"), "two")
                self.assertEqual(engine.process.pid, pid)
                with patch.object(main.time, "monotonic", return_value=engine.last+299):
                    engine.expire()
                self.assertEqual(engine.process.pid, pid)
                engine.last -= 301
                engine.expire()
                self.assertIsNone(engine.process)
                self.assertEqual(engine.run("three"), "three")
            finally:
                engine.close()

    def test_exif(self):
        buffer = io.BytesIO()
        image = Image.new("RGB", (30, 50))
        exif = image.getexif()
        exif[274] = 6
        image.save(buffer, "JPEG", exif=exif)
        self.assertEqual(detector.decode(buffer.getvalue()).shape, (30, 50, 3))

    def test_fallback_and_deduplication(self):
        model = object.__new__(detector.Detector)
        box = [0.1, 0.2, 0.3, 0.4]
        target = (None, box, .8)
        with patch.object(model, "session") as session, patch.object(
            detector,"regions",side_effect=[[],[target]*3]
        ), patch.object(model, "read", side_effect=[("A001",.91),("B003",.94),("A001",.99)]):
            self.assertEqual(model.detect(None),[("A001",box,.8,.99),("B003",box,.8,.94)])
            self.assertEqual([c.args[0] for c in session.call_args_list],[320,448])

    def test_no_fallback_on_valid_result(self):
        model = object.__new__(detector.Detector)
        with patch.object(model,"session") as session, patch.object(
            detector,"regions",return_value=[(None,[0,0,1,1],.7)]
        ), patch.object(model,"read",return_value=("0007",.98)):
            self.assertEqual(model.detect(None)[0][0],"0007")
            session.assert_called_once_with(320)

    def test_blank_image_with_real_models(self):
        model=detector.Detector()
        self.assertEqual(model.detect(np.zeros((512,768,3),dtype=np.uint8)),[])
        self.assertEqual(set(model.sessions),{320,448})


if __name__ == "__main__":
    unittest.main()
